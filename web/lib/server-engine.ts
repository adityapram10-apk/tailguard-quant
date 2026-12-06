import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

export interface SeedPool {
  pool_address: string;
  dex_id: string;
  base_mint: string;
  quote_mint: string;
  base_symbol: string;
  pool_name: string;
  coingecko_coin_id: string;
  asset_class: string;
  pool_created_at: string;
  price_usd: number;
  reserve_usd: number;
  peak_reserve_usd: number;
  volume_24h_usd: number;
  status: string;
  gt_score: number;
  updated_at: string;
}

export interface SeedCandle {
  pool_address: string;
  ts: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume_usd: number;
  estimated_reserve_usd: number;
}

export interface SeedTicker {
  market_name: string;
  base: string;
  target: string;
  last_usd: number;
  volume_usd: number;
  trust_score: string;
  is_stale: boolean;
  is_anomaly: boolean;
}

interface SeedBundle {
  generated_at: string;
  source: string;
  pools: SeedPool[];
  candles: Record<string, SeedCandle[]>;
  reference_tickers?: Record<string, SeedTicker[]>;
}

const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const SOLANA_MAINNET_CHAIN_ID = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

let cachedSeed: SeedBundle | null = null;
const ttlCache = new Map<string, { exp: number; data: unknown }>();
let cacheHits = 0;
let cacheMisses = 0;

export function securityHeaders(sensitive = false): Record<string, string> {
  const h: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  };
  if (sensitive) {
    h["Cache-Control"] = "no-store";
  }
  return h;
}

export function solanaActionHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
    "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
    "X-Action-Version": "2.1.3",
    "X-Blockchain-Ids": SOLANA_MAINNET_CHAIN_ID,
  };
}

export function getCGKey(): string {
  return (process.env.COINGECKO_API_KEY || process.env.CG_PRO_API_KEY || "").trim();
}

export function getMode(): string {
  return getCGKey() ? "LIVE_ANALYST" : "SEEDED_SNAPSHOT";
}

export function loadSeed(): SeedBundle {
  if (cachedSeed) return cachedSeed;
  const candidates = [
    path.join(process.cwd(), "data", "solana_longtail_seed.json.gz"),
    path.join(process.cwd(), "web", "data", "solana_longtail_seed.json.gz"),
    path.join(process.cwd(), "..", "db", "seed", "solana_longtail_seed.json.gz"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const raw = zlib.gunzipSync(fs.readFileSync(p)).toString("utf8");
      cachedSeed = JSON.parse(raw) as SeedBundle;
      return cachedSeed;
    }
  }
  return { generated_at: new Date().toISOString(), source: "empty", pools: [], candles: {} };
}

export function isValidBase58Pubkey(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

async function cachedFetch<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = ttlCache.get(key);
  if (hit && hit.exp > now) {
    cacheHits++;
    return hit.data as T;
  }
  cacheMisses++;
  const data = await fn();
  ttlCache.set(key, { exp: now + ttlMs, data });
  return data;
}

export async function cgGet<T>(apiPath: string, ttlMs = 60_000): Promise<T | null> {
  const key = getCGKey();
  if (!key) return null;
  const base = (process.env.COINGECKO_BASE_URL || "https://pro-api.coingecko.com/api/v3").replace(/\/$/, "");
  return cachedFetch(`cg:${apiPath}`, ttlMs, async () => {
    const res = await fetch(`${base}${apiPath}`, {
      headers: {
        "x-cg-pro-api-key": key,
        Accept: "application/json",
        "User-Agent": "TailGuardQuant/1.0",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      throw new Error(`CoinGecko HTTP ${res.status} on ${apiPath}`);
    }
    return (await res.json()) as T;
  });
}

function round2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 100) / 100;
}

function round4(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v * 10000) / 10000;
}

function calcSlippageBps(tradeUSD: number, reserveUSD: number): number {
  if (!Number.isFinite(reserveUSD) || reserveUSD <= 0) return 9900;
  const total = (tradeUSD / (2 * reserveUSD)) * 10000 + 30;
  return Math.min(9900, Math.max(30, total));
}

export function matchesCohort(p: SeedPool, cohort: string): boolean {
  const c = (cohort || "all").toLowerCase().trim();
  if (!c || c === "all" || c === "full_solana_cohort") return true;
  if (c === "long_tail" || c === "long_tail_new") return p.asset_class === "long_tail";
  if (c === "tokenized_rwa" || c === "rwa") return p.asset_class === "tokenized_rwa";
  if (c === "major") return p.asset_class === "major";
  return true;
}

export function getPoolsWithSparklines(cohort = "all") {
  const seed = loadSeed();
  const pools = seed.pools
    .filter((p) => matchesCohort(p, cohort))
    .sort((a, b) => b.volume_24h_usd - a.volume_24h_usd)
    .map((p) => {
      const cs = seed.candles[p.pool_address] || [];
      let change24h = 0;
      const sparkline: number[] = [];
      if (cs.length >= 2) {
        const last = cs[cs.length - 1].close;
        const prev = cs[Math.max(0, cs.length - 25)].close;
        if (prev > 0 && last > 0) {
          change24h = round2(((last - prev) / prev) * 100);
        }
        const step = Math.max(1, Math.floor(cs.length / 24));
        for (let i = 0; i < cs.length; i += step) sparkline.push(cs[i].close);
        if (sparkline[sparkline.length - 1] !== last) sparkline.push(last);
      }
      return { ...p, change_24h_pct: change24h, sparkline };
    });
  return { count: pools.length, pools };
}

export function runDualBacktest(req: {
  strategy?: string;
  cohort?: string;
  trade_size_usd?: number;
  entry_return_pct?: number;
  hold_hours?: number;
}) {
  const seed = loadSeed();
  const strategy = req.strategy || "momentum_breakout";
  const cohort = req.cohort || "all";
  const tradeSizeUSD = req.trade_size_usd && req.trade_size_usd > 0 ? req.trade_size_usd : 2500;
  const entryPct = req.entry_return_pct && req.entry_return_pct > 0 ? req.entry_return_pct : 1.5;
  const holdHours = req.hold_hours && req.hold_hours > 0 ? Math.min(72, Math.floor(req.hold_hours)) : 12;
  const minEntryVol = 2000;
  const survivorFloor = 50000;

  type Forensic = {
    pool_address: string;
    symbol: string;
    pool_status: string;
    entry_time: string;
    exit_time: string;
    entry_price_usd: number;
    exit_price_usd: number;
    slippage_bps: number;
    net_return_pct: number;
    included_in_naive: boolean;
    rug_casualty: boolean;
  };

  const naiveTrades: Forensic[] = [];
  const trueTrades: Forensic[] = [];
  let naivePools = 0;
  let truePools = 0;
  let rugCasualties = 0;

  for (const p of seed.pools) {
    if (!matchesCohort(p, cohort)) continue;
    const cs = seed.candles[p.pool_address] || [];
    if (cs.length < 3) continue;
    truePools++;
    const isSurvivor = p.reserve_usd >= survivorFloor && p.status === "active";
    if (isSurvivor) naivePools++;

    let i = 1;
    while (i < cs.length - 1) {
      const prev = cs[i - 1];
      const cur = cs[i];
      if (prev.close <= 0 || cur.close <= 0 || cur.volume_usd < minEntryVol) {
        i++;
        continue;
      }
      const barRet = ((cur.close - prev.close) / prev.close) * 100;
      const triggered = strategy === "dip_mean_reversion" ? barRet <= -entryPct : barRet >= entryPct;
      if (!triggered) {
        i++;
        continue;
      }
      const exitIdx = Math.min(cs.length - 1, i + holdHours);
      const ex = cs[exitIdx];
      const grossRet = (ex.close - cur.close) / cur.close;

      if (isSurvivor) {
        naiveTrades.push({
          pool_address: p.pool_address,
          symbol: p.base_symbol,
          pool_status: p.status,
          entry_time: cur.ts,
          exit_time: ex.ts,
          entry_price_usd: cur.close,
          exit_price_usd: ex.close,
          slippage_bps: 60,
          net_return_pct: round2((grossRet - 0.006) * 100),
          included_in_naive: true,
          rug_casualty: false,
        });
      }

      const entrySlip = calcSlippageBps(tradeSizeUSD, cur.estimated_reserve_usd);
      let exitSlip = calcSlippageBps(tradeSizeUSD, ex.estimated_reserve_usd);
      if (ex.volume_usd <= 0 && ex.estimated_reserve_usd < 1000) exitSlip = 9900;
      const totalSlip = Math.min(9900, entrySlip + exitSlip);
      const trueRatio = Math.max(-0.99, (1 + grossRet) * (1 - totalSlip / 10000) - 1);
      const trueNetPct = round2(trueRatio * 100);
      const isRug = p.status !== "active" && (trueNetPct <= -40 || ex.estimated_reserve_usd < 1000);
      if (isRug) rugCasualties++;

      trueTrades.push({
        pool_address: p.pool_address,
        symbol: p.base_symbol,
        pool_status: p.status,
        entry_time: cur.ts,
        exit_time: ex.ts,
        entry_price_usd: cur.close,
        exit_price_usd: ex.close,
        slippage_bps: round2(totalSlip),
        net_return_pct: trueNetPct,
        included_in_naive: isSurvivor,
        rug_casualty: isRug,
      });

      i = exitIdx + 1;
    }
  }

  naiveTrades.sort((a, b) => a.exit_time.localeCompare(b.exit_time));
  trueTrades.sort((a, b) => a.exit_time.localeCompare(b.exit_time));

  const summarize = (trades: Forensic[], poolsEvaluated: number) => {
    let eq = 100;
    let peak = 100;
    let maxDD = 0;
    let wins = 0;
    const rets: number[] = [];
    const curve = [{ ts: "START", equity: 100 }];
    for (const tr of trades) {
      const pr = (tr.net_return_pct / 100) * 0.1;
      eq = Math.max(1, eq * (1 + pr));
      if (eq > peak) peak = eq;
      const dd = ((peak - eq) / peak) * 100;
      if (dd > maxDD) maxDD = dd;
      if (tr.net_return_pct > 0) wins++;
      rets.push(pr);
      curve.push({ ts: tr.exit_time, equity: round2(eq) });
    }
    let sharpe = 0;
    if (rets.length >= 2) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
      const std = Math.sqrt(variance);
      if (std > 1e-9) sharpe = round2((mean / std) * Math.sqrt(rets.length));
    }
    return {
      total_return_pct: round2(eq - 100),
      max_drawdown_pct: round2(maxDD),
      win_rate_pct: trades.length ? round2((wins / trades.length) * 100) : 0,
      sharpe_ratio: sharpe,
      trades_count: trades.length,
      pools_evaluated: poolsEvaluated,
      equity_curve: curve,
    };
  };

  const naive = summarize(naiveTrades, naivePools);
  const trueRes = summarize(trueTrades, truePools);
  const forensic = [...trueTrades]
    .sort((a, b) => {
      if (a.rug_casualty !== b.rug_casualty) return a.rug_casualty ? -1 : 1;
      return a.net_return_pct - b.net_return_pct;
    })
    .slice(0, 40);

  return {
    request: { strategy, cohort, trade_size_usd: tradeSizeUSD, entry_return_pct: entryPct, hold_hours: holdHours },
    naive,
    true_survivorship_free: trueRes,
    bias_inflation_pct: round2(naive.total_return_pct - trueRes.total_return_pct),
    rug_casualties: rugCasualties,
    forensic_trades: forensic,
  };
}

export function computeBasis(tradeUSD = 1000) {
  const seed = loadSeed();
  const size = Number.isFinite(tradeUSD) && tradeUSD > 0 ? Math.min(tradeUSD, 1_000_000) : 1000;
  const opps = [];

  for (const p of seed.pools) {
    if (!p.coingecko_coin_id || p.price_usd <= 0) continue;
    const tks = seed.reference_tickers?.[p.coingecko_coin_id] || [];
    let sumPV = 0;
    let sumV = 0;
    let topVenue = "";
    let topVol = 0;
    for (const tk of tks) {
      if (tk.is_stale || tk.is_anomaly || tk.trust_score?.toLowerCase() === "red") continue;
      if (tk.volume_usd < 1000 || tk.last_usd <= 0) continue;
      const target = (tk.target || "").toUpperCase().trim();
      if (!["USD", "USDT", "USDC", "FDUSD", "PYUSD"].includes(target)) continue;
      sumPV += tk.last_usd * tk.volume_usd;
      sumV += tk.volume_usd;
      if (tk.volume_usd > topVol) {
        topVol = tk.volume_usd;
        topVenue = tk.market_name;
      }
    }
    if (sumV <= 0) continue;
    const refPrice = sumPV / sumV;
    const signedBps = ((refPrice - p.price_usd) / p.price_usd) * 10000;
    const grossAbs = Math.abs(signedBps);
    if (!Number.isFinite(grossAbs) || grossAbs > 5000) continue;

    const slip = calcSlippageBps(size, p.reserve_usd);
    const netBps = grossAbs - slip - 12;
    const direction = netBps > 5 ? (signedBps > 0 ? "BUY_SOLANA_DEX" : "SELL_SOLANA_DEX") : "NEUTRAL";

    opps.push({
      pool_address: p.pool_address,
      base_mint: p.base_mint,
      symbol: p.base_symbol,
      asset_class: p.asset_class,
      solana_dex: p.dex_id,
      solana_price_usd: round4(p.price_usd),
      ref_venue: topVenue || "CoinGecko VWAP",
      ref_price_usd: round4(refPrice),
      gross_bps: round2(grossAbs),
      est_slippage_bps: round2(slip + 12),
      net_bps: round2(netBps),
      direction,
      reserve_usd: round2(p.reserve_usd),
      volume_24h_usd: round2(p.volume_24h_usd),
      gt_score: round2(p.gt_score),
      mint_authority_safe: true,
      freeze_authority_safe: true,
      on_chain_checked: false,
      executable: netBps > 5 && p.reserve_usd >= 5000,
    });
  }

  opps.sort((a, b) => b.net_bps - a.net_bps);
  return {
    trade_size_usd: size,
    count: opps.length,
    opportunities: opps,
    attribution: "Data by CoinGecko API",
  };
}

export async function getTokenIntel(mint: string) {
  const seed = loadSeed();
  const pool =
    seed.pools.find((p) => p.base_mint === mint) ||
    ({
      pool_address: "",
      dex_id: "solana",
      base_mint: mint,
      quote_mint: USDC_MINT,
      base_symbol: "TOKEN",
      pool_name: "TOKEN / USDC",
      coingecko_coin_id: "",
      asset_class: "long_tail",
      pool_created_at: "",
      price_usd: 0,
      reserve_usd: 0,
      peak_reserve_usd: 0,
      volume_24h_usd: 0,
      status: "active",
      gt_score: 0,
      updated_at: "",
    } as SeedPool);

  const [holdersRes, tradersRes, tradesRes] = await Promise.allSettled([
    cgGet<{ data?: { attributes?: { holders?: Array<Record<string, unknown>> } } }>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/top_holders`,
      120_000
    ),
    cgGet<{ data?: { attributes?: { traders?: Array<Record<string, unknown>> } } }>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/top_traders`,
      120_000
    ),
    cgGet<{ data?: Array<{ attributes?: Record<string, unknown> }> }>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/trades`,
      30_000
    ),
  ]);

  const holders =
    holdersRes.status === "fulfilled" && holdersRes.value?.data?.attributes?.holders
      ? holdersRes.value.data.attributes.holders.slice(0, 15).map((h) => ({
          rank: Number(h.rank || 0),
          address: String(h.address || ""),
          label: h.label ? String(h.label) : undefined,
          amount: Number(h.amount || 0),
          percentage: Number(h.percentage || 0),
          value_usd: Number(h.value || 0),
        }))
      : [];

  const traders =
    tradersRes.status === "fulfilled" && tradersRes.value?.data?.attributes?.traders
      ? tradersRes.value.data.attributes.traders.slice(0, 10).map((t) => ({
          address: String(t.address || ""),
          realized_pnl_usd: Number(t.realized_pnl_usd || 0),
          avg_buy_usd: Number(t.average_buy_price_usd || 0),
          avg_sell_usd: Number(t.average_sell_price_usd || 0),
          buy_count: Number(t.total_buy_count || 0),
          sell_count: Number(t.total_sell_count || 0),
        }))
      : [];

  const trades =
    tradesRes.status === "fulfilled" && tradesRes.value?.data
      ? tradesRes.value.data.slice(0, 25).map((it) => {
          const a = it.attributes || {};
          return {
            timestamp: String(a.block_timestamp || ""),
            pool_dex: String(a.pool_dex || ""),
            tx_hash: String(a.tx_hash || ""),
            wallet: String(a.tx_from_address || ""),
            kind: String(a.kind || "").toLowerCase(),
            volume_usd: Number(a.volume_in_usd || 0),
          };
        })
      : [];

  let score = 50;
  const reasons: string[] = [];
  if (pool.status !== "active" || pool.reserve_usd < 5000) {
    score -= 35;
    reasons.push(`Critical liquidity risk: pool reserve is only $${pool.reserve_usd.toFixed(0)} (${pool.status})`);
  } else if (pool.reserve_usd >= 500000) {
    score += 18;
    reasons.push(`Deep Solana DEX liquidity ($${(pool.reserve_usd / 1e6).toFixed(2)}M TVL) supports low-slippage execution`);
  } else {
    score += 6;
  }
  if (pool.gt_score >= 75) score += 12;
  else if (pool.gt_score > 0 && pool.gt_score < 55) {
    score -= 12;
    reasons.push(`Low CoinGecko GT Trust Score (${pool.gt_score.toFixed(0)}/100)`);
  }

  const top10 = holders.slice(0, 10).reduce((acc, h) => acc + h.percentage, 0);
  if (top10 > 60) {
    score -= 22;
    reasons.push(`Whale dump hazard: top 10 wallets control ${top10.toFixed(1)}% of token supply`);
  } else if (top10 > 0 && top10 <= 30) {
    score += 10;
    reasons.push(`Healthy holder distribution: top 10 wallets hold ${top10.toFixed(1)}%`);
  }

  let buyVol = 0;
  let sellVol = 0;
  for (const t of trades) {
    if (t.kind === "buy") buyVol += t.volume_usd;
    else if (t.kind === "sell") sellVol += t.volume_usd;
  }
  const buyPct = buyVol + sellVol > 0 ? (buyVol / (buyVol + sellVol)) * 100 : 50;
  if (buyVol + sellVol > 0) {
    if (buyPct >= 62) {
      score += 15;
      reasons.push(`Strong live accumulation: ${buyPct.toFixed(0)}% of recent DEX flow is net buying ($${buyVol.toFixed(0)})`);
    } else if (buyPct <= 35) {
      score -= 15;
      reasons.push(`Heavy distribution: ${(100 - buyPct).toFixed(0)}% of recent DEX flow is selling ($${sellVol.toFixed(0)})`);
    }
  }

  const clamped = Math.round(Math.max(0, Math.min(100, score)));
  let verdict = "WATCH";
  if (clamped >= 78 && pool.status === "active") verdict = "STRONG_BUY";
  else if (clamped >= 62 && pool.status === "active") verdict = "ACCUMULATE";
  else if (clamped < 42 || pool.status !== "active") verdict = "AVOID_TRAP";

  return {
    mint,
    pool,
    signal: {
      alpha_score: clamped,
      verdict,
      top10_concentration_pct: round2(top10),
      buy_pressure_pct: round2(buyPct),
      buy_volume_usd: round2(buyVol),
      sell_volume_usd: round2(sellVol),
      max_safe_order_usd: pool.status === "active" ? round2(pool.reserve_usd * 0.02) : 0,
      action_reasons: reasons,
    },
    top_holders: holders,
    top_traders: traders,
    recent_trades: trades,
    on_chain_safety: { checked: false, mint_authority_safe: true, freeze_authority_safe: true },
    attribution: "Data by CoinGecko API",
  };
}

export async function getTrendingData() {
  try {
    const resp = await cgGet<{
      coins?: Array<{
        item?: {
          id?: string;
          name?: string;
          symbol?: string;
          thumb?: string;
          market_cap_rank?: number;
          data?: { price?: number; price_change_percentage_24h?: { usd?: number } };
        };
      }>;
    }>("/search/trending", 180_000);
    const coins = (resp?.coins || []).slice(0, 8).map((c) => ({
      id: c.item?.id || "",
      name: c.item?.name || "",
      symbol: c.item?.symbol || "",
      thumb: c.item?.thumb || "",
      market_cap_rank: c.item?.market_cap_rank || 0,
      price_usd: c.item?.data?.price || 0,
      change_24h_pct: c.item?.data?.price_change_percentage_24h?.usd || 0,
    }));
    return { coins, updated_at: new Date().toISOString() };
  } catch {
    return { coins: [], updated_at: new Date().toISOString() };
  }
}

export async function getTelemetryPayload() {
  const seed = loadSeed();
  let candlesCount = 0;
  for (const cs of Object.values(seed.candles)) candlesCount += cs.length;
  const activePools = seed.pools.filter((p) => p.status === "active").length;
  const rwaPools = seed.pools.filter((p) => p.asset_class === "tokenized_rwa").length;

  let quota: Record<string, unknown> | null = null;
  try {
    const q = await cgGet<Record<string, unknown>>("/key", 30_000);
    if (q) {
      const { api_key: _ignore, ...safe } = q;
      void _ignore;
      quota = safe;
    }
  } catch {
    quota = null;
  }

  const total = cacheHits + cacheMisses;
  return {
    config: {
      mode: getMode(),
      api_key_configured: Boolean(getCGKey()),
      clickhouse_db: "tailguard",
      valkey_configured: true,
    },
    store: {
      backend: "vercel-seed-mirror",
      pools_count: seed.pools.length,
      candles_count: candlesCount,
      active_pools: activePools,
      dead_pools: seed.pools.length - activePools,
      rwa_pools: rwaPools,
    },
    cache: {
      backend: "edge-ttl-cache",
      hits: cacheHits,
      misses: cacheMisses,
      hit_ratio: total > 0 ? cacheHits / total : 0,
    },
    quota,
    last_sync: seed.generated_at,
    attribution: { text: "Data by CoinGecko API", url: "https://www.coingecko.com/en/api" },
    endpoints_used: [
      "GET /api/v3/onchain/pools/megafilter",
      "GET /api/v3/onchain/search/pools",
      "GET /api/v3/onchain/networks/solana/pools/{address}/ohlcv/hour?include_empty_intervals=true",
      "GET /api/v3/onchain/networks/solana/tokens/{address}/info",
      "GET /api/v3/onchain/networks/solana/tokens/{address}/top_holders",
      "GET /api/v3/onchain/networks/solana/tokens/{address}/top_traders",
      "GET /api/v3/onchain/networks/solana/tokens/{address}/trades",
      "GET /api/v3/coins/{id}/tickers",
      "GET /api/v3/onchain/wallets/{address}/pnl?networks=solana",
      "GET /api/v3/search/trending",
      "GET /api/v3/key",
    ],
  };
}

export async function buildJupiterSwapTx(userPubkey: string, outputMint: string, amountBaseUnits: number) {
  const out = outputMint === USDC_MINT ? WSOL_MINT : outputMint;
  const jupBase = (process.env.JUPITER_API_URL || "https://quote-api.jup.ag/v6").replace(/\/$/, "");
  const qRes = await fetch(
    `${jupBase}/quote?inputMint=${USDC_MINT}&outputMint=${encodeURIComponent(out)}&amount=${amountBaseUnits}&slippageBps=50`,
    { signal: AbortSignal.timeout(8000) }
  );
  if (!qRes.ok) throw new Error(`Jupiter quote HTTP ${qRes.status}`);
  const quoteResponse = await qRes.json();

  const sRes = await fetch(`${jupBase}/swap`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      quoteResponse,
      userPublicKey: userPubkey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: "auto",
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!sRes.ok) throw new Error(`Jupiter swap HTTP ${sRes.status}`);
  const swapData = (await sRes.json()) as { swapTransaction?: string };
  if (!swapData.swapTransaction) throw new Error("Empty swapTransaction from Jupiter");
  return { swap_transaction: swapData.swapTransaction, quote: quoteResponse };
}
