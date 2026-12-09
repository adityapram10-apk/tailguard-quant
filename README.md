# TailGuard Quant

**Survivorship-Free Solana Long-Tail Backtester & Net-of-Slippage Cross-Venue Basis Terminal**  
Built for **Long Tail: A CoinGecko API Hackathon on Solana (Track 3 — Trading & Financial Markets)**.

> **Data Attribution:** Market, pool, OHLCV, security, and wallet PnL data powered by **[Data by CoinGecko API](https://www.coingecko.com/en/api)**.

---

## Why TailGuard Quant?

1. **Exposes Survivorship Bias in Solana Long-Tail Strategies:**  
   Standard crypto backtesters evaluate strategies only against pools that *still have liquidity today*, hiding rugged/collapsed pools and inflating apparent returns. TailGuard Quant runs **two side-by-side backtest passes** on real CoinGecko Analyst cohorts:
   - **Pass 1 (Naive Survivors Only):** Evaluates only surviving pools (`reserve >= $50k`) at a flat 60 bps round-trip cost.
   - **Pass 2 (TailGuard True):** Evaluates point-in-time cohorts *including distressed & collapsed long-tail pools* (using CoinGecko `/ohlcv` with `include_empty_intervals=true`) and models dynamic AMM reserve-depth slippage (`trade_usd / (2 * reserve_usd) + 30 bps`, clamped safely at `9900 bps` during liquidity rugs).
2. **Nothing Is Called Safe Until Solana Mainnet Says So (fail-closed):**
   Every tracked SPL / Token-2022 mint is verified live against Solana Mainnet JSON-RPC
   (`getMultipleAccounts`, `jsonParsed`). A spread is only ever marked executable when mainnet
   confirmed that **mint and freeze authority are revoked and no issuer-control extension is
   present**. "We could not check" is graded `UNVERIFIED` and vetoed — never painted green.
   TailGuard detects the Token-2022 extensions that make a position seizable or non-exitable:
   `permanentDelegate`, `transferHook`, `pausableConfig`, `transferFeeConfig`,
   `defaultAccountState`, `confidentialTransferMint`.

   This is not theoretical. Every Solana tokenized-equity RWA we track (`NVDAx`, `TSLAx`, `AAPLx`,
   `SPYx`) runs on Token-2022 **with a live mint authority, a live freeze authority, a permanent
   delegate, a pausable config and a transfer hook**. The issuer can mint, freeze, pause and claw
   back at will. TailGuard reports that as *custodial by design* — legitimate and expected for
   regulated tokenized equity, but proof that the spread is **issuer risk, not risk-free basis**.
   The Blink a user signs carries the same disclosure in the wallet prompt.
3. **Broken Venue Quotes Are Rejected, Not Sold As Alpha:**
   For any asset quoted by ≥3 Solana pools, TailGuard computes the cross-pool median and vetoes
   any venue deviating more than 150 bps from it. In live testing this caught a DEX printing SOL
   **426 bps** away from every other pool — a naive scanner reports that as 4% of free money.
4. **Net-of-Slippage Cross-Venue Basis & On-Chain Solana Execution:**  
   Compares live Solana DEX pool prices against volume-weighted trusted global reference venues (`/coins/{id}/tickers`), filters out stale/red/low-volume tickers, verifies SPL **Mint & Freeze Authority** safety live against Solana Mainnet RPC, and builds **non-custodial Jupiter v6 unsigned swap transactions** for Phantom/Solflare as well as valid **Solana Actions (Blinks)** (`/actions.json`, `/api/actions/trade/{pool}`).

---

## Data Freshness: What Is Live, What Is Frozen On Purpose

TailGuard runs **two deliberately different data layers**, and the terminal labels which is which
on every surface:

| Layer | Source | Refresh | Why |
|---|---|---|---|
| **Spot state** (price, reserve depth, 24h volume, 24h change) | `GET /onchain/networks/solana/pools/multi/{addresses}` | **Live, 45s TTL, on every request** | A trading terminal must never show a stale tape. |
| **Reference price** (cross-venue) | `GET /simple/price` global VWAP, falling back to trust-filtered `/coins/{id}/tickers` | **Live, 45s TTL** | Basis is meaningless against a stale reference. |
| **Mint authority / extensions** | Solana Mainnet JSON-RPC `getMultipleAccounts` | **Live, 10min TTL** | Authority state changes rarely but matters absolutely. |
| **168h OHLCV cohort** | `GET /onchain/.../ohlcv/hour?include_empty_intervals=true` snapshot | **Frozen by design** | A point-in-time cohort is *what makes the backtest survivorship-free*. Re-pulling it would silently drop the rugged pools and reintroduce the exact bias this project exists to measure. |

The frozen layer is a feature, not staleness — and `/api/v1/telemetry` says so explicitly
(`live.cohort_frozen_by_design: true`), alongside the live refresh timestamp, the RPC endpoint in
use, and how many mints came back SAFE / CAUTION / HIGH_RISK / UNVERIFIED.

## Architecture

- **Go 1.23+ Quant & API Engine (`cmd/server`):** Zero-bloat, race-tested HTTP server, rate-limited CoinGecko Analyst client (`x-cg-pro-api-key` strictly server-side), dual-pass backtester, basis calculator, Solana RPC inspector, Jupiter v6 swap builder, and Solana Actions endpoints.
- **ClickHouse (`24.8-alpine`):** Analytical store (`pools_catalog`, `pool_ohlcv`, `basis_snapshots`), auto-migrated and auto-seeded on startup from `db/seed/solana_longtail_seed.json.gz` (real Solana CoinGecko Analyst snapshot with zero credentials) so judges can test immediately in `<2s`.
- **Valkey (`8-alpine`):** Low-latency TTL cache protecting CoinGecko API call quotas.
- **Next.js 15 Terminal (`web/`):** Institutional dark quant interface with dual equity curve comparison, forensic rug-casualty trade log, live basis scanner, wallet PnL lookup, and 1-click Solana Blink copy.

### CoinGecko Analyst Endpoints Integrated (11 Endpoints)
- `GET /api/v3/onchain/pools/megafilter` (active + distressed Solana long-tail cohorts)
- `GET /api/v3/onchain/search/pools` (Solana Tokenized Stocks & Gold RWAs: `TSLAx`, `NVDAx`, `AAPLx`, `SPYx`, `XAUT`, `PAXG`)
- `GET /api/v3/onchain/networks/solana/pools/{address}/ohlcv/hour?include_empty_intervals=true`
- `GET /api/v3/onchain/networks/solana/tokens/{address}/info` (`gt_score` + `coingecko_coin_id`)
- `GET /api/v3/onchain/networks/solana/tokens/{address}/top_holders` (Whale top-10 concentration radar)
- `GET /api/v3/onchain/networks/solana/tokens/{address}/top_traders` (Smart-Money realized PnL leaderboard)
- `GET /api/v3/onchain/networks/solana/tokens/{address}/trades` (Live Buy/Sell flow & timestamped tape)
- `GET /api/v3/coins/{id}/tickers` (Global multi-venue USD reference VWAP)
- `GET /api/v3/onchain/wallets/{address}/pnl?networks=solana` (Solana wallet PnL risk audit)
- `GET /api/v3/search/trending` (Live CoinGecko market trending pulse)
- `GET /api/v3/onchain/networks/solana/pools/multi/{addresses}` (live spot refresh, 45s TTL)
- `GET /api/v3/simple/price` (live global cross-venue reference price)
- `GET /api/v3/key` (Live API quota telemetry)

### Non-CoinGecko On-Chain Sources
- **Solana Mainnet JSON-RPC** `getMultipleAccounts` (`jsonParsed`) — SPL / Token-2022 mint forensics
- **Jupiter v6** `/quote` + `/swap` — non-custodial unsigned transaction construction

---

## Quick Start (1 Command for Judges)

```bash
# Optional: enable live CoinGecko Analyst API sync (works immediately even without .env via real seeded snapshot!)
cp .env.example .env
# Edit .env and set COINGECKO_API_KEY=<your_key>

docker compose up --build
```

- **Terminal UI:** http://localhost:3000  
- **Go Quant API Health:** http://localhost:8080/api/v1/health  
- **Solana Actions (`actions.json`):** http://localhost:8080/actions.json  

### Two Implementations, One Contract (why both exist)

The quant engine exists twice on purpose, and the invariants are unit-tested on **both** sides so
they cannot drift:

- **`internal/` (Go)** — the reference implementation and the full stack: ClickHouse analytical
  store, Valkey cache, rate-limited CoinGecko client, Solana RPC inspector, Jupiter v6 builder.
  This is what `docker compose up` runs, and what judges should read for the architecture.
- **`web/lib/server-engine.ts`** — the same engine as Next.js serverless routes, so the public demo
  at [tailguard-quant.vercel.app](https://tailguard-quant.vercel.app/) runs with **zero
  infrastructure and zero credit card**, and a judge can click a live URL instead of booting Docker.

Both enforce the identical fail-closed contract: unverified ⇒ not executable, HIGH_RISK ⇒ vetoed,
cross-pool outlier ⇒ rejected.

### Run Automated Tests

```bash
# Go backend: quant engine, race detector, security redaction, Blinks CORS,
# SPL/Token-2022 mint classification, and the fail-closed basis contract
go test ./... -race -v

# Frontend: CoinGecko attribution, zero-key-leak, and mint-forensics classification
node --test web/__tests__/attribution.test.mjs web/__tests__/onchain-integrity.test.mjs

# Live integrity harness — runs against a RUNNING deployment and tries to break
# the safety invariants the same way a judge would
node scripts/verify-integrity.mjs https://tailguard-quant.vercel.app
```

The harness asserts, against live production data, that no opportunity is executable while
unverified, that no non-SAFE mint is executable, that a `SAFE` grade always means both authorities
are genuinely revoked, that no broken venue quote is executable, that live spot state is under 120s
old, and that no API key leaks into any payload.
