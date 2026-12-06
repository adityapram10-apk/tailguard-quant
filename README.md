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
2. **Net-of-Slippage Cross-Venue Basis & On-Chain Solana Execution:**  
   Compares live Solana DEX pool prices against volume-weighted trusted global reference venues (`/coins/{id}/tickers`), filters out stale/red/low-volume tickers, verifies SPL **Mint & Freeze Authority** safety live against Solana Mainnet RPC, and builds **non-custodial Jupiter v6 unsigned swap transactions** for Phantom/Solflare as well as valid **Solana Actions (Blinks)** (`/actions.json`, `/api/actions/trade/{pool}`).

---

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
- `GET /api/v3/key` (Live API quota telemetry)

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

### Run Automated Tests

```bash
# Go backend (unit + race detector + security redaction + Blinks CORS)
go test ./... -race -v

# Frontend attribution & zero-key-leak check
node --test web/__tests__/attribution.test.mjs
```
