# TailGuard Quant — Design Specification

**Date:** 2026-12-06  
**Target Event:** Superteam Earn × CoinGecko API "Long Tail" Solana Hackathon (Dec 1–15, 2026; Results Dec 22, 2026)  
**Target Track:** Track 3 — *Trading & Financial Markets with CoinGecko Data*  
**Prize Target:** Top 3 Cash Tier (1st: $3,000 USDC, 2nd: $2,000 USDC, 3rd: $1,250 USDC; note 4th–5th award API plans only)

---

## 1. Intent & Why

Retail and quantitative traders operating on Solana's "long tail" (newly launched tokens, thin DEX pools, and tokenized stocks/RWAs) lose money in two predictable ways:

1. **Survivorship Bias in Backtesting:** Almost every crypto backtester tests strategies (momentum, mean-reversion, LP fee farming) exclusively against tokens that *still have liquidity today*. Tokens whose liquidity evaporated or rugged mid-window disappear from naive candidate lists, inflating backtested Sharpe ratios and hiding catastrophic drawdowns.
2. **Blind Cross-Venue Basis & Liquidity Slippage:** Long-tail Solana assets and tokenized equities/commodities frequently trade on Raydium/Orca/Meteora at significant spreads (basis) against global CEX/spot reference prices, or across fragmented Solana pools. Raw price spreads look profitable until AMM reserve depth, pool fees, and Solana mint/freeze authority risks are factored in.

**TailGuard Quant** solves both problems in one institutional-grade terminal built on **Go + ClickHouse + Valkey + Next.js + Solana**:
- **Survivorship-Free Cohort Backtester:** Pulls alive, decaying, and collapsed Solana pools via CoinGecko Analyst `/onchain/pools/megafilter` + `/ohlcv` (with `include_empty_intervals=true`), stores historical candles in ClickHouse, and runs side-by-side backtests comparing *Naive (Survivors Only)* vs *True (Survivorship-Free + Reserve-Depth Slippage)* equity curves.
- **Net-of-Slippage Cross-Venue Basis Scanner:** Compares live Solana DEX pool prices against CoinGecko global multi-exchange reference prices (`/coins/{id}/tickers` & multi-pool Solana spreads), deducts real AMM price impact + Jupiter v6 route slippage, verifies on-chain Solana SPL mint/freeze authority safety via Solana RPC, and lets traders execute or share the trade in one click via **Phantom/Solflare Wallet + Solana Actions (Blinks)**.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Score top marks across all 5 official judging pillars:
  1. **Usefulness:** Actionable quant edge (side-by-side survivorship-bias delta + net-profitable basis alerts).
  2. **CoinGecko Data at Work:** Deep, indispensable use of Analyst-tier endpoints (`/onchain/pools/megafilter`, `/onchain/networks/solana/new_pools`, `/onchain/networks/solana/pools/{address}/ohlcv/{timeframe}`, `/onchain/networks/solana/tokens/{address}/info`, `/rwas/{id}/tickers`, `/onchain/wallets/{address}/pnl`).
  3. **Execution:** 1-command `docker compose up --build` that works immediately for judges—even *before* configuring an API key via deterministic seeded real-market ClickHouse snapshots, switching seamlessly to live CoinGecko Analyst ingestion when `COINGECKO_API_KEY` is provided.
  4. **Solana Integration:** Direct Solana mainnet RPC mint/authority & vault reserve inspection, `@solana/wallet-adapter` connection (plus live wallet PnL & long-tail risk audit), Jupiter v6 unsigned swap transaction builder, and valid Solana Actions (`actions.json` + `/api/actions/trade`) Blink endpoints.
  5. **Design & Demo:** Institutional dark quant terminal (high-density tables, Lightweight Charts equity & spread charts, mandatory **"Data by CoinGecko API"** attribution badge & links on all data views per official Builder Kit rules) ready for a crisp 3-minute demo video.
- **Zero Capital Cost (Rp0):** Uses complimentary hackathon CoinGecko Analyst API key, public Solana mainnet RPC (with configurable custom RPC env var), free Jupiter v6 quote/swap API, local Docker Compose development, and optional free Cloudflare Tunnel / Vercel deployment for live demo URL.

### Non-Goals
- Custodial wallet key storage or server-side private-key automated bot trading (all transactions are unsigned base64 VersionedTransactions signed client-side by the user's Solana wallet, keeping regulatory & security risk zero).
- Multi-chain execution outside Solana (other venues/CEXs serve strictly as CoinGecko reference price feeds for cross-venue basis calculation).
- Paid cloud database/server hosting.

### Anti-Goals (Failure Modes Even If Code Runs)
- **Superficial CoinGecko wrapper:** Simply displaying `/simple/price` token tables or an LLM chat box talking about prices—instant rejection from Top 3.
- **Leaking or hardcoding credentials:** Any API key committed to git, logged to stdout, or exposed to browser network requests (`CG_PRO_API_KEY` must remain strictly server-side in Go backend via `.env`).
- **Judge setup friction:** Requiring judges to run manual SQL migrations, install Go/Rust/Node toolchains locally, or wait 15 minutes for backfill before seeing charts.
- **Exhausting CoinGecko Analyst monthly call quota:** Unbounded polling loops without Valkey TTL caching and rate limiting.

---

## 3. Constraints

- **Hardware:** Apple Silicon M1, 16 GB RAM (`arm64` Docker images required for ClickHouse, Valkey, Go, Node; keep container memory limits lean: ClickHouse ≤ 2 GB, Valkey ≤ 256 MB).
- **Budget:** Strictly $0 / Rp0.
- **Timeline:** Submissions close **December 15, 2026** (9 days from spec date); target code-complete in 4–5 evenings, leaving buffer for testing, public deployment, README polish, and 3-minute demo video.
- **User Schedule:** User works full-time morning-to-afternoon; AI handles 90% of implementation, unit/integration testing, and Docker orchestration; user reviews architecture, puts `CG_PRO_API_KEY` into local `.env` privately, records/approves demo, and submits on Superteam Earn.
- **Credential Hygiene:** `COINGECKO_API_KEY` (with fallback alias `CG_PRO_API_KEY`) is stored strictly in `.env` (`chmod 600`, gitignored) and never exposed to browser clients, commits, or external subagents. The repository ships `.env.example` with placeholders only.
- **Mandatory Attribution:** Every screen displaying market/onchain data includes visible `"Data by CoinGecko API"` attribution linking to `https://www.coingecko.com/en/api` in compliance with official Long Tail Builder Kit rules.

---

## 4. Approaches Considered (Architect's Call)

The user delegated target selection to the architect. Three viable hackathon approaches were evaluated:

1. **Approach A — Track 3: TailGuard Quant (Go + ClickHouse + Valkey + Next.js + Solana RPC/Jupiter/Blinks)** *(Selected — Architect's Call)*
   - *Tradeoff:* Higher backend/quant engineering complexity than a simple web app, but directly matches the user's daily strengths (Go, ClickHouse, Valkey, Next.js, Docker, Security) and explicitly answers Track 3's prompt (*non-survivorship-biased backtesters & cross-venue basis monitors* across crypto and tokenized stocks/RWAs). Maximizes Top-3 cash probability.
2. **Approach B — Track 5: Solana Seeker Android Mobile App**
   - *Tradeoff:* Fewer competitors and access to 8 Seeker hardware prizes, but slower emulator/APK QA loop and weaker showcase for ClickHouse/Go backend depth.
3. **Approach C — Track 2: Autonomous Treasury AI Agent**
   - *Tradeoff:* Easier narrative, but Track 2 (*AI Agents*) is the most overcrowded track in 2026 Solana hackathons and risks requiring paid LLM API credits for heavy agent loops.

---

## 5. System Architecture & Technical Design *(Architect's Calls)*

### 5.1 Service Topology (`docker-compose.yml`)

```
+-------------------------------------------------------------------+
| Browser (Judge / Trader)                                          |
| Next.js 15 Terminal (Port 3000) + Phantom/Solflare Wallet Adapter |
+-------------------+-------------------------------+---------------+
                    | HTTP / SSE (/api/v1/*)        | Solana Actions
                    v                               v (/api/actions/*)
+-------------------------------------------------------------------+
| Go 1.23 Quant & API Server (Port 8080)                            |
| - Rate-Limited CoinGecko Analyst Client (x-cg-pro-api-key)        |
| - Survivorship-Free Backtest Engine (Naive vs True Cohort)        |
| - Cross-Venue Basis & AMM Slippage Calculator                     |
| - Solana RPC Mint/Freeze/Vault Inspector + Jupiter v6 Tx Builder  |
+---------+-----------------------------+---------------------------+
          |                             |
          v                             v
+-------------------+         +-------------------------------------+
| Valkey 8 (6379)   |         | ClickHouse 24.8 Alpine (8123/9000)  |
| - API TTL Cache   |         | - pools_catalog (alive + dead)      |
| - Rate Limiter    |         | - pool_ohlcv_15m / 1h               |
| - Live Basis Feed |         | - reference_tickers                 |
+-------------------+         | - backtest_runs                     |
                              +-------------------------------------+
```

### 5.2 CoinGecko Analyst API Integration (Server-Side Go Only)

Base URL: `https://pro-api.coingecko.com/api/v3` with header `x-cg-pro-api-key: $CG_PRO_API_KEY` (auto-falls back to Demo API or Seeded Snapshot Mode if unset, clearly badged in UI header as `LIVE ANALYST API` vs `SEEDED SNAPSHOT MODE`).

1. **Cohort Discovery (Alive + Decaying/Dead Long-Tail Pools):**
   - `GET /onchain/pools/megafilter?networks=solana&sort=pool_created_at_desc` across multiple liquidity brackets:
     - *Healthy Survivors:* `reserve_usd_min=50000&volume_24h_usd_min=25000`
     - *Distressed / Decaying Tail:* `reserve_usd_min=500&reserve_usd_max=10000&pool_age_min=72` (captures pools that launched, traded, and lost 80–99% of liquidity/activity—essential for survivorship-bias demonstration!).
   - `GET /onchain/networks/solana/new_pools` (tracks fresh launches over 48h).
2. **Historical OHLCV with Empty Intervals:**
   - `GET /onchain/networks/solana/pools/{pool_address}/ohlcv/hour?aggregate=1&limit=720&currency=usd&include_empty_intervals=true`
   - `include_empty_intervals=true` preserves flat/zero-volume dead zones after liquidity rugs instead of dropping timestamps.
3. **Cross-Venue & Tokenized Asset Reference Prices:**
   - `GET /coins/markets?vs_currency=usd&category=solana-ecosystem` and tokenized stock/RWA categories (`tokenized-stock`, `real-world-assets-rwa`, plus major dual-listed Solana tokens) paired with `GET /coins/{id}/tickers` and `GET /onchain/networks/solana/tokens/{mint}/pools` to compare:
     - **Solana DEX Pool Price** (Raydium / Orca / Meteora) vs **Volume-Weighted CEX / Global Reference Price** (or Cross-DEX Solana spread).

### 5.3 ClickHouse Schema (`db/migrations/001_init.sql`, auto-applied on Go startup)

1. `pools_catalog` (`ReplacingMergeTree(updated_at)`):
   - `pool_address String`, `dex_id LowCardinality(String)`, `base_mint String`, `quote_mint String`, `base_symbol String`, `coingecko_coin_id String`, `asset_class Enum8('long_tail'=1, 'tokenized_rwa'=2, 'major'=3)`, `pool_created_at DateTime`, `reserve_usd Float64`, `peak_reserve_usd Float64`, `volume_24h_usd Float64`, `status Enum8('active'=1, 'distressed'=2, 'dead'=3)`, `updated_at DateTime`.
2. `pool_ohlcv` (`ReplacingMergeTree()`):
   - `pool_address String`, `ts DateTime`, `open Float64`, `high Float64`, `low Float64`, `close Float64`, `volume_usd Float64`, `estimated_reserve_usd Float64` — `ORDER BY (pool_address, ts)`.
3. `basis_snapshots` (`MergeTree()`):
   - `ts DateTime`, `base_mint String`, `symbol String`, `solana_pool_address String`, `solana_dex String`, `solana_price_usd Float64`, `ref_venue String`, `ref_price_usd Float64`, `gross_bps Float64`, `est_slippage_bps Float64`, `net_bps Float64`, `reserve_usd Float64`, `mint_authority_safe UInt8`, `freeze_authority_safe UInt8` — `ORDER BY (symbol, ts)` with 7-day TTL.

### 5.4 Core Quantitative Logic

1. **Survivorship-Free Backtester (`internal/quant/backtest.go`):**
   - Built-in strategies configurable from UI:
     - *Breakout Momentum* (buy when N-hour return > X% and volume > Y, trailing stop / time exit).
     - *Mean-Reversion Dip Buyer* (buy Z% drop from 24h high, exit on mean recovery).
     - *Concentrated/Constant-Product LP Yield vs Drawdown Proxy*.
   - Runs **two parallel passes** over the exact same time window and strategy parameters:
     - **Pass 1 — Naive Survivor-Only:** Filters universe to pools where *current* `reserve_usd >= $50,000` today (simulating standard flawed backtests) and assumes flat 30 bps execution slippage.
     - **Pass 2 — TailGuard True Backtest:** Selects universe strictly using **point-in-time state at entry timestamp `t`** (any pool that had volume/liquidity at `t`, including pools that subsequently died/rugged at `t + k`!), models execution slippage dynamically from pool reserve (`trade_size_usd / (2 * reserve_usd_at_t) + dex_fee`), and marks positions in pools whose volume drops to zero + reserve collapses >90% at actual recoverable exit value.
   - Outputs side-by-side metrics: **Total Return %, Max Drawdown %, Win Rate, Sharpe Ratio, Rug/Illiquidity Casualties Count, and Survival Bias Inflation Delta (%)**, plus time-series equity curves for both passes.

2. **Net Cross-Venue Basis & Solana On-Chain Safety (`internal/quant/basis.go` + `internal/solana/inspector.go`):**
   - For trade size $S$ (default $1,000 USD, adjustable slider $100–$25,000):
     - `gross_bps = ((ref_price - solana_dex_price) / solana_dex_price) * 10000` (signed direction: Buy Solana DEX if undervalued vs ref, or Sell/Avoid if overvalued).
     - Queries **Jupiter Quote API v6** (`https://quote-api.jup.ag/v6/quote`) cached 15s in Valkey (with constant-product analytical fallback if offline) for exact output amount and `priceImpactPct`.
     - Queries **Solana Mainnet RPC** (`getAccountInfo` jsonParsed on `base_mint`) cached 10m in Valkey to verify `mintAuthority == null` and `freezeAuthority == null` (critical anti-honeypot check on long-tail tokens!).
     - `net_bps = abs(gross_bps) - jupiter_slippage_bps - dex_and_priority_fee_bps`.

### 5.5 Solana Execution & Solana Actions / Blinks (`internal/solana/actions.go`)

- **Direct Wallet Swap:** Frontend connects Phantom/Solflare via `@solana/wallet-adapter-react`. Clicking **"Execute via Jupiter"** calls Go `POST /api/v1/solana/swap-tx` (`{ userPublicKey, inputMint, outputMint, amountLamports, slippageBps }`), which fetches the unsigned `swapTransaction` base64 from Jupiter v6 (`https://quote-api.jup.ag/v6/swap`) and returns it for client wallet signing & submission.
- **Solana Actions / Blinks Compliance:**
  - `GET /actions.json` maps `/trade/*` -> `/api/actions/trade/*` with proper CORS headers (`Access-Control-Allow-Origin: *`, `X-Action-Version`, `X-Blockchain-Ids`).
  - `GET /api/actions/trade/{pool_address}` returns Action metadata (token symbol, live Net Basis bps, Solana authority safety badge, quick buttons: Swap $50 / $250 / $1,000 USDC).
  - `POST /api/actions/trade/{pool_address}` accepts `{ account }` and returns an unsigned Jupiter swap transaction so any Blink client / dialect inspector validates cleanly!

### 5.6 Frontend UX (3 Focused Views, Institutional Quant Aesthetic)

1. **Tab 1 — Survivorship-Free Backtester (Hero View):**
   - Strategy & Universe selector (Long-Tail New Pools, Established + Distressed Solana Cohort, Tokenized RWA/Equities) + Position Size slider + Run button (<200ms ClickHouse query).
   - Dual Equity Curve chart (*Emerald line: Naive Survivor-Only* vs *Amber/Crimson line: True Survivorship-Free*) + big callout card: **"Survivorship Bias Overstated Returns by +X.X% (Caught N Rugged/Illiquid Pools)"** + trade-by-trade forensic table showing which dead pools killed the naive illusion.
2. **Tab 2 — Live Cross-Venue Basis & RWA Scanner:**
   - Real-time table sorted by `Net Profitable Basis (bps)` after Jupiter slippage, showing Solana DEX Price vs Global Reference Price, Liquidity Reserve, On-Chain Mint/Freeze Safety Shield, **"Trade (Wallet)"** button, and **"Copy Blink URL"** button.
3. **Tab 3 — Data & Ingestion Telemetry (CoinGecko Judge Showcase):**
   - Shows live CoinGecko Analyst endpoints powering the terminal, ClickHouse row counts, Valkey cache hit ratio, API quota budget meter, and a **"Sync Live Cohort Now"** button (rate-limited safely).

---

## 6. Seeded Snapshot Strategy (Zero-Friction Judge Guarantee)

- Repository ships with `db/seed/solana_longtail_seed.json.gz` (generated once using the user's CoinGecko Analyst key during development from **real** Solana pools, real rugged/distressed pools, and real OHLCV candles, containing zero credentials).
- On startup, if `pools_catalog` is empty, the Go server automatically loads the real historical seed into ClickHouse in <2 seconds.
- When `CG_PRO_API_KEY` is present in `.env`, background workers + the "Sync Live Cohort" button pull fresh live pools/candles from `pro-api.coingecko.com` and upsert them into ClickHouse.

---

## 7. What Is Left to the Builder

- Exact Go project package layout (`cmd/server`, `internal/coingecko`, `internal/clickhouse`, `internal/quant`, `internal/solana`), HTTP router choice (`chi` or stdlib `net/http` Go 1.22+ mux), and exact UI component decomposition in Next.js.
- Exact visual typography/color tokens within a clean dark institutional trading terminal palette (no purple AI gradients).
- Selection of 40–80 representative Solana pools (healthy + distressed + tokenized RWA) harvested from CoinGecko Analyst API for the default snapshot seed.
- Deployment script for live demo URL (Cloudflare Tunnel / VPS / Vercel frontend + tunnelled backend during Dec 15–22 judging window).
