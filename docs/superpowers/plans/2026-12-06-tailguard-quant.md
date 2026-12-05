# TailGuard Quant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build **TailGuard Quant**, a survivorship-free Solana DEX cohort backtester and net-of-slippage cross-venue basis & RWA execution terminal powered by CoinGecko Analyst API, Go, ClickHouse, Valkey, Next.js, and Solana Jupiter/Actions.

**Architecture:** A Go HTTP & quant engine (`cmd/server`) ingests alive, distressed, and rugged Solana pools, historical OHLCV (`include_empty_intervals=true`), and tokenized RWA/CEX reference tickers from CoinGecko Pro API (`pro-api.coingecko.com/api/v3`), caching hot responses in Valkey and persisting analytical series in ClickHouse (auto-seeded on startup from a real snapshot so judges get sub-2s zero-config startup). A Next.js 15 dark institutional terminal renders side-by-side Naive vs Survivorship-Free equity curves, live net-of-slippage basis opportunities, Solana SPL mint/freeze authority checks, Phantom/Solflare Jupiter v6 unsigned swaps, and Solana Actions (`actions.json` Blinks) with mandatory `"Data by CoinGecko API"` attribution.

**Tech Stack:** Go 1.23+ (`darwin/arm64` / Linux `arm64`), ClickHouse 24.8 Alpine HTTP interface, Valkey 8 Alpine, Next.js 15 (TypeScript, Tailwind CSS, Lightweight Charts, `@solana/web3.js`, `@solana/wallet-adapter-react`), Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-06-tailguard-quant-design.md`

## Global Constraints

- **Budget:** Strictly $0 / Rp0; use complimentary CoinGecko Analyst API (`500 req/min`, `500,000 calls/month`), public Solana RPC, and Jupiter v6 public API.
- **Hardware & Container Footprint:** `arm64`-compatible images; ClickHouse memory limit ≤ 2 GB, Valkey ≤ 256 MB.
- **Credential Isolation:** Read `COINGECKO_API_KEY` (fallback `CG_PRO_API_KEY`) strictly in Go backend from `.env` (`chmod 600`, gitignored). Never log, echo, commit, or return the key in any HTTP payload or subagent prompt.
- **Mandatory Attribution:** Render visible `"Data by CoinGecko API"` linking to `https://www.coingecko.com/en/api` across every UI view and README.
- **Zero-Friction Judge Startup:** `docker compose up --build` must auto-migrate ClickHouse and auto-load `db/seed/solana_longtail_seed.json.gz` in <2s when tables are empty, operating in `SEEDED_SNAPSHOT` mode if no key is configured and `LIVE_ANALYST` mode when `COINGECKO_API_KEY` is set.

## Review Focus

1. **Zero/collapsed pool reserve during rug events (`estimated_reserve_usd <= 0`):** Division by zero in slippage/exit math produces `NaN`/`+Inf` and breaks Go `encoding/json` unless slippage is clamped (max `9900 bps`) and outputs are sanitized (`Task 4: TestRunBacktest_ZeroReserveRugPoolNoNaN`).
2. **Missing API key or upstream error URL/header leak:** Missing `COINGECKO_API_KEY` must gracefully report `SEEDED_SNAPSHOT` mode, and upstream HTTP errors must never include `x-cg-pro-api-key` in returned error strings (`Task 2: TestClient_MissingKeyAndRedactedErrors`).
3. **Stale or non-USD reference tickers inflating cross-venue basis:** Low-volume (`<$1,000`), untrusted (`trust_score == "red"`), or unnormalized tickers must be excluded so basis spreads reflect real executable USD spreads (`Task 5: TestComputeBasis_FiltersStaleAndNonUSDTickers`).
4. **Solana Actions (Blinks) CORS preflight & malformed base58 wallet pubkeys:** `OPTIONS` and `GET/POST /api/actions/trade/{pool}` must include `Access-Control-Allow-Origin: *`, `X-Action-Version`, and `X-Blockchain-Ids`, and return `400` on invalid base58 `account` inputs (`Task 6: TestActionsHandler_CORSPreflightAndInvalidPubkey`).
5. **Telemetry endpoint secret leakage:** `GET /api/v1/telemetry` must surface quota metrics (`rate_limit_request_per_minute`, `current_remaining_monthly_calls`) while stripping any sensitive configuration values (`Task 6: TestTelemetryHandler_NeverExposesAPIKey`).

---

## File Structure

- `go.mod`, `go.sum` — Go module `tailguard-quant` (minimal deps: stdlib `net/http` Go 1.22+ routing + lightweight Redis/RESP & ClickHouse HTTP JSONEachRow client so Docker builds in seconds with zero heavy CGo).
- `db/migrations/001_init.sql` — ClickHouse tables (`pools_catalog`, `pool_ohlcv`, `basis_snapshots`).
- `db/seed/solana_longtail_seed.json.gz` & `cmd/seedgen/main.go` — Real Solana cohort + distressed/rugged pool + RWA seed generator using CoinGecko Analyst API, producing deterministic compressed seed data with zero secrets.
- `internal/config/config.go` — Env loader (`COINGECKO_API_KEY` / `CG_PRO_API_KEY`, ClickHouse, Valkey, Solana RPC, Jupiter URLs) with secret redaction.
- `internal/cache/valkey.go` — Minimal Valkey cache & token-bucket rate limiter with in-memory fallback for unit tests / standalone runs.
- `internal/store/clickhouse.go` — ClickHouse HTTP SQL migration runner, batch `JSONEachRow` upserter, auto-seed loader, and analytical queries.
- `internal/coingecko/client.go` — Rate-limited CoinGecko Pro v3 client (`/ping`, `/key`, `/onchain/pools/megafilter`, `/onchain/networks/solana/new_pools`, `/onchain/networks/solana/pools/{addr}/ohlcv/{tf}`, `/onchain/networks/solana/tokens/{addr}/info`, `/coins/{id}/tickers`, `/rwas/{id}/tickers`, `/onchain/wallets/{addr}/pnl`).
- `internal/quant/backtest.go` — Dual-pass backtester (*Pass 1: Naive Survivors Only* vs *Pass 2: Point-in-Time Survivorship-Free + Dynamic Reserve Slippage*) supporting `momentum_breakout` and `dip_mean_reversion`.
- `internal/quant/basis.go` — Cross-Venue Basis & RWA spread engine combining Solana DEX pool price, CoinGecko global reference price, Jupiter quote impact, and net bps calculation.
- `internal/solana/inspector.go` — Solana JSON-RPC `getAccountInfo` (`jsonParsed`) SPL mint/freeze authority safety checker + Jupiter v6 quote & unsigned `swapTransaction` builder.
- `internal/api/server.go` & `internal/api/actions.go` — REST handlers (`/api/v1/health`, `/api/v1/telemetry`, `/api/v1/pools`, `/api/v1/backtest`, `/api/v1/basis`, `/api/v1/wallet/{addr}/risk`, `/api/v1/sync`, `/api/v1/solana/swap-tx`) + Solana Actions (`/actions.json`, `/api/actions/trade/{pool}`).
- `cmd/server/main.go` — Server entrypoint with graceful shutdown.
- `web/` — Next.js 15 TypeScript + Tailwind dark quant terminal (`app/page.tsx`, `components/BacktestPanel.tsx`, `components/BasisScanner.tsx`, `components/TelemetryPanel.tsx`, `components/WalletRiskDrawer.tsx`, `components/CoinGeckoBadge.tsx`).
- `Dockerfile.api`, `web/Dockerfile`, `docker-compose.yml`, `README.md` — 1-command judge startup (`docker compose up --build`) + complete architecture & attribution docs.

---

### Task 1: Repository Init, Config Redaction, & Valkey Cache Layer

**Files:**
- Create: `go.mod`
- Create: `internal/config/config.go`
- Create: `internal/config/config_test.go`
- Create: `internal/cache/valkey.go`
- Create: `internal/cache/valkey_test.go`

**Interfaces:**
- Produces:
  - `config.Load() Config` (`Mode() string` returning `"LIVE_ANALYST"` or `"SEEDED_SNAPSHOT"`, `RedactedSummary() map[string]any`)
  - `cache.Store` interface: `Get(ctx context.Context, key string) ([]byte, bool)`, `Set(ctx context.Context, key string, val []byte, ttl time.Duration) error`, `Stats() CacheStats`

- [ ] **Step 1: Initialize Git repo & Go module and write failing config/cache tests**

Run `git init` in `/Users/venom/oprek/content`, verify `git status` never lists `.env`, create `go.mod` (`module tailguard-quant`), and write:
- `TestLoad_SupportsPrimaryAndFallbackEnvWithoutLeakingKey` in `internal/config/config_test.go` asserting `cfg.Mode() == "LIVE_ANALYST"` when `COINGECKO_API_KEY` is set, `"SEEDED_SNAPSHOT"` when empty, and `!strings.Contains(fmt.Sprint(cfg.RedactedSummary()), "secret-test-key")`.
- `TestMemoryFallbackCache_TTLExpiryAndHitRatio` in `internal/cache/valkey_test.go` asserting `Get` hits before TTL, misses after TTL, and increments `Hits`/`Misses`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `go test ./internal/config ./internal/cache -v`
Expected: FAIL (undefined `Load`, `NewStore`).

- [ ] **Step 3: Implement `internal/config/config.go` and `internal/cache/valkey.go`**

Implement `config.Load()` (reading env vars + optional `.env` parser for standalone `go run` outside Docker) and `cache.NewStore(valkeyAddr string)` using raw RESP2 over `net.Conn` with automatic fallback to thread-safe in-memory TTL map when Valkey is unreachable.

- [ ] **Step 4: Run tests to verify they pass**

Run: `go test ./internal/config ./internal/cache -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git status --short # confirm .env is NOT listed
git add .gitignore .env.example docs/ go.mod internal/config internal/cache
git commit -m "feat(core): add redacted config loader and Valkey TTL cache"
```

---

### Task 2: CoinGecko Analyst Pro API Client

**Files:**
- Create: `internal/coingecko/types.go`
- Create: `internal/coingecko/client.go`
- Create: `internal/coingecko/client_test.go`

**Interfaces:**
- Consumes: `config.Config`, `cache.Store`
- Produces:
  - `type Client struct` with `NewClient(cfg config.Config, c cache.Store, httpClient *http.Client) *Client`
  - `GetKeyUsage(ctx) (*KeyUsage, error)`
  - `FetchMegafilterPools(ctx, opts MegafilterOpts) ([]PoolRecord, error)`
  - `FetchPoolOHLCV(ctx, poolAddr, timeframe string, aggregate, limit int) ([]Candle, error)`
  - `FetchTokenInfo(ctx, mintAddr string) (*TokenSecurityInfo, error)`
  - `FetchCoinTickers(ctx, coinID string) ([]VenueTicker, error)`
  - `FetchWalletPnL(ctx, walletAddr string) (*WalletPnLSummary, error)`

- [ ] **Step 1: Write failing client & error-redaction tests**

In `internal/coingecko/client_test.go` using `httptest.NewServer`:
- `TestClient_MegafilterAndOHLCVParsing`: verifies `x-cg-pro-api-key` header is sent, `include_empty_intervals=true` is attached on OHLCV requests, second identical call hits `cache.Store`, and JSON payloads parse into `PoolRecord` and `Candle`.
- `TestClient_MissingKeyAndRedactedErrors` (*Review Focus #2*): verifies `ErrNoAPIKey` when key is empty, and when upstream returns `429`/`500`, the returned `error.Error()` never contains the API key string.

- [ ] **Step 2: Run tests to verify they fail**

Run: `go test ./internal/coingecko -v`
Expected: FAIL

- [ ] **Step 3: Implement rate-limited CoinGecko Pro v3 client**

Implement token-bucket rate limiter (`8 req/sec` steady, well under `500 req/min` limit), Valkey TTL caching (`60s` megafilter/tickers, `300s` OHLCV/token info), and strict header/URL scrubbing on errors.

- [ ] **Step 4: Run tests to verify they pass**

Run: `go test ./internal/coingecko -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add internal/coingecko
git commit -m "feat(coingecko): implement rate-limited Analyst API client"
```

---

### Task 3: ClickHouse Store, Schema Migration, & Real-Market Seed Generator

**Files:**
- Create: `db/migrations/001_init.sql`
- Create: `internal/store/clickhouse.go`
- Create: `internal/store/clickhouse_test.go`
- Create: `cmd/seedgen/main.go`
- Create: `db/seed/solana_longtail_seed.json.gz`

**Interfaces:**
- Consumes: `coingecko.PoolRecord`, `coingecko.Candle`
- Produces:
  - `type Repository interface`: `MigrateAndSeed(ctx) error`, `UpsertPools(ctx, []coingecko.PoolRecord) error`, `UpsertCandles(ctx, poolAddr string, []coingecko.Candle) error`, `ListPools(ctx, cohort string) ([]coingecko.PoolRecord, error)`, `LoadCohortSeries(ctx, cohort string) (map[string]PoolSeries, error)`, `RowCounts(ctx) (TableCounts, error)`

- [ ] **Step 1: Write failing store & seed loader tests**

In `internal/store/clickhouse_test.go`:
- `TestInMemoryAndClickHouseCodec_SeedRoundTrip`: verifies gzipped seed JSON loads non-empty `active`, `distressed`, and `dead` Solana pools plus `tokenized_rwa` assets, and `LoadCohortSeries` returns chronologically sorted candles per pool.

- [ ] **Step 2: Run test to verify it fails**

Run: `go test ./internal/store -v`
Expected: FAIL

- [ ] **Step 3: Implement ClickHouse HTTP repository (with seamless embedded memory mirror if ClickHouse container is still warming) & harvest real seed**

Implement `001_init.sql`, `internal/store/clickhouse.go`, and `cmd/seedgen/main.go`. Run `go run ./cmd/seedgen` once locally against the live CoinGecko Analyst API to populate `db/seed/solana_longtail_seed.json.gz` with real Solana survivor pools, distressed/collapsed long-tail pools, and tokenized stocks/RWAs (e.g. Solana xStocks / gold / major dual-listed tokens) — verifying zero credentials exist inside the generated `.json.gz`.

- [ ] **Step 4: Run tests and verify seed integrity**

Run: `go test ./internal/store -v`
Expected: PASS, and `zgrep -i "CG-" db/seed/solana_longtail_seed.json.gz` returns exit code 1 (no matches).

- [ ] **Step 5: Commit**

```bash
git add db/ internal/store cmd/seedgen
git commit -m "feat(store): add ClickHouse schema and real Solana long-tail seed"
```

---

### Task 4: Survivorship-Free Dual-Pass Backtest Engine

**Files:**
- Create: `internal/quant/backtest.go`
- Create: `internal/quant/backtest_test.go`

**Interfaces:**
- Consumes: `store.PoolSeries`
- Produces:
  - `RunBacktest(series map[string]store.PoolSeries, req BacktestRequest) BacktestComparison`
  - `BacktestComparison` containing `Naive MetricsAndCurve`, `TrueSurvivorshipFree MetricsAndCurve`, `BiasInflationPct float64`, `RugCasualties int`, `ForensicTrades []TradeForensic`

- [ ] **Step 1: Write failing quant backtester tests**

In `internal/quant/backtest_test.go`:
- `TestRunBacktest_ExposesSurvivorshipBiasDelta`: constructs 2 surviving pools (+25% gain) and 2 pools that pump early then collapse >92% in reserve/price; asserts `Naive` ignores the dead pools (because final reserve < $50k) while `TrueSurvivorshipFree` enters them point-in-time, resulting in `Naive.TotalReturnPct > TrueSurvivorshipFree.TotalReturnPct` and `RugCasualties >= 1`.
- `TestRunBacktest_ZeroReserveRugPoolNoNaN` (*Review Focus #1*): sets `estimated_reserve_usd = 0` and `volume_usd = 0` mid-series, asserts `json.Marshal(result)` succeeds with zero `NaN`/`Inf` errors and slippage clamps at `9900` bps.

- [ ] **Step 2: Run tests to verify they fail**

Run: `go test ./internal/quant -v`
Expected: FAIL

- [ ] **Step 3: Implement `RunBacktest` for `momentum_breakout` and `dip_mean_reversion`**

Implement both strategy engines, point-in-time universe eligibility vs end-of-window survivor bias filter, AMM reserve slippage (`clamp(tradeUSD/(2*reserveUSD)*10000 + 30, 30, 9900)`), Sharpe & max-drawdown calculators, and `sanitizeFloat` guards.

- [ ] **Step 4: Run tests to verify they pass**

Run: `go test ./internal/quant -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add internal/quant
git commit -m "feat(quant): implement dual-pass survivorship-free backtester"
```

---

### Task 5: Net Cross-Venue Basis Engine & Solana On-Chain Safety / Jupiter Builder

**Files:**
- Create: `internal/quant/basis.go`
- Create: `internal/quant/basis_test.go`
- Create: `internal/solana/inspector.go`
- Create: `internal/solana/inspector_test.go`

**Interfaces:**
- Consumes: `coingecko.PoolRecord`, `coingecko.VenueTicker`, `cache.Store`
- Produces:
  - `quant.ComputeBasisOpportunities(inputs []AssetVenueSnapshot, tradeSizeUSD float64) []BasisOpportunity`
  - `solana.Inspector`: `CheckMintSafety(ctx, mint string) (MintSafety, error)`, `GetJupiterQuote(ctx, inMint, outMint string, amountLamports uint64, slippageBps int) (*JupiterQuote, error)`, `BuildSwapTransaction(ctx, userPubkey string, quote *JupiterQuote) (string, error)`, `ValidatePubkey(s string) bool`

- [ ] **Step 1: Write failing basis filter & Solana mint/pubkey tests**

- `TestComputeBasis_FiltersStaleAndNonUSDTickers` (*Review Focus #3*) in `internal/quant/basis_test.go`: feeds a valid CEX USD ticker (`$142.50`, `trust_score: "green"`, `vol: $500k`), a stale ticker (`is_stale: true`), and a low-volume red ticker (`$999.00`, `vol: $50`); asserts `ComputeBasisOpportunities` computes reference price strictly from trusted active USD tickers and deducts slippage + fees from `NetBps`.
- `TestCheckMintSafetyAndPubkeyValidation` in `internal/solana/inspector_test.go`: mocks Solana RPC `getAccountInfo` JSON-RPC response verifying `MintAuthoritySafe == false` when `mintAuthority != nil` and `ValidatePubkey` rejects invalid base58 strings / wrong byte lengths.

- [ ] **Step 2: Run tests to verify they fail**

Run: `go test ./internal/quant ./internal/solana -v`
Expected: FAIL

- [ ] **Step 3: Implement `basis.go` and `inspector.go`**

Implement volume-weighted trusted USD reference price calculation, AMM/Jupiter impact deduction, base58 32-byte pubkey validator, Solana RPC `getAccountInfo` (`jsonParsed`) parser, and Jupiter v6 `/quote` + `/swap` client.

- [ ] **Step 4: Run tests to verify they pass**

Run: `go test ./internal/quant ./internal/solana -v`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add internal/quant internal/solana
git commit -m "feat(solana,quant): add net cross-venue basis and Solana RPC/Jupiter integration"
```

---

### Task 6: REST API, Telemetry Redaction, & Solana Actions (Blinks) Server

**Files:**
- Create: `internal/api/server.go`
- Create: `internal/api/actions.go`
- Create: `internal/api/server_test.go`
- Create: `cmd/server/main.go`

**Interfaces:**
- Consumes: `config.Config`, `store.Repository`, `coingecko.Client`, `solana.Inspector`, `quant.*`
- Produces HTTP endpoints on `:8080`:
  - `GET /api/v1/health`, `GET /api/v1/telemetry`, `GET /api/v1/pools`, `POST /api/v1/backtest`, `GET /api/v1/basis?trade_usd=1000`, `GET /api/v1/wallet/{address}/risk`, `POST /api/v1/sync`, `POST /api/v1/solana/swap-tx`
  - `GET /actions.json`, `OPTIONS|GET|POST /api/actions/trade/{pool}`

- [ ] **Step 1: Write failing API, Blinks CORS, and telemetry security tests**

In `internal/api/server_test.go`:
- `TestActionsHandler_CORSPreflightAndInvalidPubkey` (*Review Focus #4*): verifies `OPTIONS /api/actions/trade/{pool}` returns `200` with `Access-Control-Allow-Origin: *`, `X-Action-Version`, and `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`, `GET` returns valid Solana Action metadata with trade buttons, and `POST` with `"account": "not-a-pubkey"` returns `400`.
- `TestTelemetryHandler_NeverExposesAPIKey` (*Review Focus #5*): initializes server with test `COINGECKO_API_KEY="CG-SUPER-SECRET-TEST"`, requests `GET /api/v1/telemetry`, asserts `200` and `!strings.Contains(body, "CG-SUPER-SECRET-TEST")`.
- `TestBacktestAndBasisEndpoints_EndToEnd`: verifies `POST /api/v1/backtest` and `GET /api/v1/basis` return non-empty curves and opportunities from seeded store.

- [ ] **Step 2: Run tests to verify they fail**

Run: `go test ./internal/api/... -v`
Expected: FAIL

- [ ] **Step 3: Implement `internal/api/server.go`, `internal/api/actions.go`, and `cmd/server/main.go`**

Wire all REST routes, background/on-demand live sync worker, Wallet PnL + survivor exposure endpoint, and Solana Actions spec-compliant handlers.

- [ ] **Step 4: Run full Go test suite**

Run: `go test ./... -race -v`
Expected: PASS across all packages with zero data races.

- [ ] **Step 5: Commit**

```bash
git add internal/api cmd/server
git commit -m "feat(api): add quant REST endpoints, wallet audit, and Solana Actions Blinks"
```

---

### Task 7: Next.js Institutional Quant Terminal, Docker Compose, & End-to-End Verification

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/next.config.ts`, `web/postcss.config.mjs`, `web/app/globals.css`, `web/app/layout.tsx`, `web/app/page.tsx`
- Create: `web/lib/api.ts`, `web/components/CoinGeckoBadge.tsx`, `web/components/EquityChart.tsx`, `web/components/BacktestPanel.tsx`, `web/components/BasisScanner.tsx`, `web/components/WalletRiskDrawer.tsx`, `web/components/TelemetryPanel.tsx`
- Create: `Dockerfile.api`, `web/Dockerfile`, `docker-compose.yml`, `README.md`

**Interfaces:**
- Consumes: Backend HTTP API (`NEXT_PUBLIC_API_URL`, defaulting to `http://localhost:8080`)
- Produces: Production Next.js web app (`:3000`) + full `docker compose up --build` stack (`clickhouse`, `valkey`, `api`, `web`).

- [ ] **Step 1: Scaffold `web/` and write component/attribution verification test**

Create minimal Next.js 15 TypeScript app in `web/` with `@solana/web3.js`, `@solana/wallet-adapter-react`, `@solana/wallet-adapter-wallets`, `lucide-react`, and SVG/Canvas high-DPI dual-curve equity chart (`EquityChart.tsx`, zero brittle external chart SSR crashes). Add `web/__tests__/attribution.test.mjs` checking build output & components include `"Data by CoinGecko API"` and `https://www.coingecko.com/en/api` and zero references to `COINGECKO_API_KEY`.

- [ ] **Step 2: Run verification test before UI implementation to confirm failure**

Run: `node --test web/__tests__/attribution.test.mjs`
Expected: FAIL

- [ ] **Step 3: Implement all 3 terminal tabs, Solana Wallet swap signing + Wallet Risk Drawer, Dockerfiles, `docker-compose.yml`, and `README.md`**

Build:
- Top bar: Live/Snapshot mode pill, Solana Wallet Connect + Wallet PnL/Risk Inspector button, and mandatory `"Data by CoinGecko API"` link badge.
- Tab 1: **Survivorship-Free Backtester** (Cohort, Strategy, Trade Size controls; Dual Equity Curve SVG/interactive crosshair chart; Bias Inflation callout card; Forensic Trade Log highlighting dead/rugged pools).
- Tab 2: **Cross-Venue Basis & RWA Scanner** (Real-time Net bps table across Solana DEXs vs global reference venues & tokenized RWAs, SPL Mint/Freeze shield badges, 1-click **Swap via Jupiter** wallet signer, **Copy Solana Blink URL**).
- Tab 3: **CoinGecko Analyst Telemetry** (Live endpoints table, ClickHouse row counts, Valkey hit ratio, Analyst API 500k quota gauge, **Sync Live Cohort** trigger).
- `docker-compose.yml` (`clickhouse/clickhouse-server:24.8-alpine` with ≤2GB memory cap, `valkey/valkey:8-alpine` ≤256MB, `api`, `web`) + comprehensive judge-ready `README.md`.

- [ ] **Step 4: Build & verify Next.js production bundle, Go race tests, and live stack smoke test**

Run:
```bash
node --test web/__tests__/attribution.test.mjs
cd web && npm run build
cd .. && go test ./... -race
docker compose up -d --build
curl -sf http://localhost:8080/api/v1/health
curl -sf http://localhost:8080/actions.json
curl -sf http://localhost:3000 | grep -i "TailGuard"
```
Expected: All tests PASS, Next.js production build succeeds cleanly, containers healthy, `/api/v1/health`, `/actions.json`, and `:3000` respond 200 OK, and `git status` confirms `.env` is untouched/untracked.

- [ ] **Step 5: Commit**

```bash
git add web/ Dockerfile.api docker-compose.yml README.md
git commit -m "feat(web,docker): ship TailGuard Quant terminal, Solana Blinks UI, and Docker stack"
```
