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

export const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const LIVE_TTL_MS = 45_000;
const RPC_TTL_MS = 600_000;
const RPC_TIMEOUT_MS = 6_000;
const DUST_RESERVE_USD = 1_000;
const OVERLAY_CACHE_KEY = "live:overlay:solana";
// A venue quote this far from the cross-pool median is treated as broken.
const OUTLIER_VETO_BPS = 150;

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

/* ------------------------------------------------------------------ *
 * LIVE LAYER 1 — CoinGecko on-chain pool overlay (real-time refresh)
 * The gzipped seed bundle is the *point-in-time cohort* used for the
 * survivorship-free backtest (it must stay frozen, that is the whole
 * point). Spot state (price / reserve / 24h volume) is refreshed live
 * from CoinGecko so the terminal never shows a stale tape.
 * ------------------------------------------------------------------ */

export interface LivePoolState {
  price_usd: number;
  reserve_usd: number;
  volume_24h_usd: number;
  change_24h_pct: number;
  buys_24h: number;
  sells_24h: number;
}

export interface LiveOverlay {
  pools: Record<string, LivePoolState>;
  refreshed_at: string;
  pools_refreshed: number;
  source: string;
}

let lastOverlay: LiveOverlay | null = null;

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

async function fetchLiveOverlay(): Promise<LiveOverlay> {
  const seed = loadSeed();
  const addrs = seed.pools.map((p) => p.pool_address).filter(Boolean);
  const pools: Record<string, LivePoolState> = {};

  const batches = chunk(addrs, 25);
  const results = await Promise.allSettled(
    batches.map((b) =>
      cgGet<{
        data?: Array<{
          attributes?: {
            address?: string;
            base_token_price_usd?: string;
            reserve_in_usd?: string;
            volume_usd?: Record<string, string>;
            price_change_percentage?: Record<string, string>;
            transactions?: Record<string, { buys?: number; sells?: number }>;
          };
        }>;
      }>(`/onchain/networks/solana/pools/multi/${b.join("%2C")}`, LIVE_TTL_MS)
    )
  );

  for (const r of results) {
    if (r.status !== "fulfilled" || !r.value?.data) continue;
    for (const item of r.value.data) {
      const a = item.attributes;
      if (!a?.address) continue;
      pools[a.address] = {
        price_usd: num(a.base_token_price_usd),
        reserve_usd: num(a.reserve_in_usd),
        volume_24h_usd: num(a.volume_usd?.h24),
        change_24h_pct: num(a.price_change_percentage?.h24),
        buys_24h: num(a.transactions?.h24?.buys),
        sells_24h: num(a.transactions?.h24?.sells),
      };
    }
  }

  const overlay: LiveOverlay = {
    pools,
    refreshed_at: new Date().toISOString(),
    pools_refreshed: Object.keys(pools).length,
    source: "GET /onchain/networks/solana/pools/multi/{addresses}",
  };
  if (overlay.pools_refreshed > 0) lastOverlay = overlay;
  return overlay;
}

export async function getLiveOverlay(force = false): Promise<LiveOverlay | null> {
  if (!getCGKey()) return null;
  try {
    if (force) ttlCache.delete(OVERLAY_CACHE_KEY);
    return await cachedFetch(OVERLAY_CACHE_KEY, LIVE_TTL_MS, fetchLiveOverlay);
  } catch {
    // Never let a CoinGecko hiccup break the terminal: fall back to the
    // last good overlay, and failing that to the frozen seed snapshot.
    return lastOverlay;
  }
}

/** Merge live spot state onto a frozen seed pool. */
export function applyOverlay(p: SeedPool, ov: LiveOverlay | null) {
  const live = ov?.pools[p.pool_address];
  if (!live || live.price_usd <= 0) {
    return { pool: p, is_live: false, live_change_24h_pct: null as number | null };
  }
  const merged: SeedPool = {
    ...p,
    price_usd: live.price_usd,
    reserve_usd: live.reserve_usd > 0 ? live.reserve_usd : p.reserve_usd,
    volume_24h_usd: live.volume_24h_usd,
    peak_reserve_usd: Math.max(p.peak_reserve_usd, live.reserve_usd),
    // A pool that bled out below the dust floor since the snapshot is
    // reclassified live — this is what keeps the rug cohort honest.
    status: live.reserve_usd < DUST_RESERVE_USD ? "dead" : p.status,
    updated_at: ov ? ov.refreshed_at : p.updated_at,
  };
  return { pool: merged, is_live: true, live_change_24h_pct: live.change_24h_pct };
}

/* ------------------------------------------------------------------ *
 * LIVE LAYER 2 — cross-venue reference price (global VWAP)
 * ------------------------------------------------------------------ */

export interface LiveRef {
  price_usd: number;
  volume_24h_usd: number;
  last_updated_at: number;
}

export async function getLiveRefPrices(force = false): Promise<Record<string, LiveRef> | null> {
  if (!getCGKey()) return null;
  const seed = loadSeed();
  const ids = [...new Set(seed.pools.map((p) => p.coingecko_coin_id).filter(Boolean))];
  if (ids.length === 0) return null;
  const apiPath = `/simple/price?ids=${ids.join("%2C")}&vs_currencies=usd&include_24hr_vol=true&include_last_updated_at=true`;
  try {
    if (force) ttlCache.delete(`cg:${apiPath}`);
    const resp = await cgGet<Record<string, { usd?: number; usd_24h_vol?: number; last_updated_at?: number }>>(
      apiPath,
      LIVE_TTL_MS
    );
    if (!resp) return null;
    const out: Record<string, LiveRef> = {};
    for (const [id, v] of Object.entries(resp)) {
      if (!v?.usd || v.usd <= 0) continue;
      out[id] = {
        price_usd: v.usd,
        volume_24h_usd: num(v.usd_24h_vol),
        last_updated_at: num(v.last_updated_at),
      };
    }
    return out;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * LIVE LAYER 3 — real Solana mainnet SPL mint forensics
 * No badge is ever painted green unless mainnet RPC actually said so.
 * ------------------------------------------------------------------ */

export interface MintSafety {
  mint: string;
  checked: boolean;
  token_program: "spl-token" | "token-2022" | "unknown";
  mint_authority: string | null;
  freeze_authority: string | null;
  mint_authority_safe: boolean;
  freeze_authority_safe: boolean;
  risky_extensions: string[];
  decimals: number;
  supply: string;
  risk_level: "SAFE" | "CAUTION" | "HIGH_RISK" | "UNVERIFIED";
  risk_reasons: string[];
  verified_at: string | null;
}

/**
 * Token-2022 extensions that hand the issuer unilateral power over a
 * holder's balance. These are exactly the properties that make a
 * "risk-free" basis arb not risk-free.
 */
const DANGEROUS_EXTENSIONS: Record<string, string> = {
  permanentDelegate: "Permanent delegate can move or burn tokens from ANY wallet without consent",
  transferHook: "Transfer hook can execute issuer code on every transfer and block exits",
  pausableConfig: "Issuer can globally pause all transfers, trapping open positions",
  confidentialTransferMint: "Confidential transfers obscure true supply and flow",
  transferFeeConfig: "Issuer-controlled transfer fee can be raised against open positions",
  defaultAccountState: "New token accounts can be frozen by default on arrival",
};

export function unverifiedSafety(mint: string): MintSafety {
  return {
    mint,
    checked: false,
    token_program: "unknown",
    mint_authority: null,
    freeze_authority: null,
    mint_authority_safe: false,
    freeze_authority_safe: false,
    risky_extensions: [],
    decimals: 0,
    supply: "0",
    risk_level: "UNVERIFIED",
    risk_reasons: ["Solana mainnet RPC did not confirm this mint — treated as unverified, not as safe"],
    verified_at: null,
  };
}

export function parseMintAccount(mint: string, acc: Record<string, unknown> | null, at: string): MintSafety {
  if (!acc) return unverifiedSafety(mint);
  const data = acc.data as { parsed?: { info?: Record<string, unknown>; type?: string } } | undefined;
  const info = data?.parsed?.info;
  if (!info || data?.parsed?.type !== "mint") return unverifiedSafety(mint);

  const owner = String(acc.owner || "");
  const program: MintSafety["token_program"] =
    owner === TOKEN_PROGRAM_ID ? "spl-token" : owner === TOKEN_2022_PROGRAM_ID ? "token-2022" : "unknown";

  const mintAuthority = info.mintAuthority ? String(info.mintAuthority) : null;
  const freezeAuthority = info.freezeAuthority ? String(info.freezeAuthority) : null;
  const exts = Array.isArray(info.extensions)
    ? (info.extensions as Array<{ extension?: string }>).map((e) => String(e.extension || ""))
    : [];
  const risky = exts.filter((e) => e in DANGEROUS_EXTENSIONS);

  // Most severe first: an issuer-control extension outranks a live authority.
  const reasons: string[] = [];
  for (const e of risky) reasons.push(`${e}: ${DANGEROUS_EXTENSIONS[e]}`);
  if (mintAuthority) reasons.push(`Mint authority still live (${mintAuthority.slice(0, 8)}…) — supply can be inflated at will`);
  if (freezeAuthority) reasons.push(`Freeze authority still live (${freezeAuthority.slice(0, 8)}…) — your token account can be frozen`);

  let risk: MintSafety["risk_level"] = "SAFE";
  if (risky.length > 0 || (mintAuthority && freezeAuthority)) risk = "HIGH_RISK";
  else if (mintAuthority || freezeAuthority) risk = "CAUTION";
  if (risk === "SAFE") reasons.push("Mint and freeze authority both revoked, no issuer-control extensions present");

  return {
    mint,
    checked: true,
    token_program: program,
    mint_authority: mintAuthority,
    freeze_authority: freezeAuthority,
    mint_authority_safe: mintAuthority === null,
    freeze_authority_safe: freezeAuthority === null,
    risky_extensions: risky,
    decimals: num(info.decimals),
    supply: String(info.supply || "0"),
    risk_level: risk,
    risk_reasons: reasons,
    verified_at: at,
  };
}

async function fetchMintSafetyBatch(mints: string[]): Promise<Record<string, MintSafety>> {
  const rpc = (process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com").trim();
  const at = new Date().toISOString();
  const out: Record<string, MintSafety> = {};
  for (const m of mints) out[m] = unverifiedSafety(m);

  const batches = chunk(mints, 90);
  const results = await Promise.allSettled(
    batches.map(async (b) => {
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getMultipleAccounts",
          params: [b, { encoding: "jsonParsed", commitment: "confirmed" }],
        }),
        signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
      const j = (await res.json()) as { result?: { value?: Array<Record<string, unknown> | null> } };
      return { mints: b, value: j.result?.value || [] };
    })
  );

  for (const r of results) {
    if (r.status !== "fulfilled") continue;
    r.value.mints.forEach((m, idx) => {
      out[m] = parseMintAccount(m, r.value.value[idx] ?? null, at);
    });
  }
  return out;
}

export async function getMintSafety(mints: string[], force = false): Promise<Record<string, MintSafety>> {
  const unique = [...new Set(mints.filter(isValidBase58Pubkey))];
  if (unique.length === 0) return {};
  const key = `rpc:mints:${unique.slice().sort().join(",")}`;
  try {
    if (force) ttlCache.delete(key);
    return await cachedFetch(key, RPC_TTL_MS, () => fetchMintSafetyBatch(unique));
  } catch {
    const out: Record<string, MintSafety> = {};
    for (const m of unique) out[m] = unverifiedSafety(m);
    return out;
  }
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

export async function getPoolsWithSparklines(cohort = "all") {
  const seed = loadSeed();
  const ov = await getLiveOverlay();

  const pools = seed.pools
    .filter((p) => matchesCohort(p, cohort))
    .map((raw) => {
      const { pool: p, is_live, live_change_24h_pct } = applyOverlay(raw, ov);
      const cs = seed.candles[raw.pool_address] || [];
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
      // Stitch the live spot print onto the end of the historical trace so
      // the sparkline terminates at the real current price, not the snapshot.
      if (is_live && sparkline.length > 0 && p.price_usd > 0) sparkline.push(p.price_usd);
      return {
        ...p,
        change_24h_pct: is_live && live_change_24h_pct !== null ? round2(live_change_24h_pct) : change24h,
        sparkline,
        is_live,
      };
    })
    .sort((a, b) => b.volume_24h_usd - a.volume_24h_usd);

  return {
    count: pools.length,
    pools,
    data: {
      live_pools: pools.filter((p) => p.is_live).length,
      refreshed_at: ov?.refreshed_at || null,
      snapshot_at: seed.generated_at,
      mode: ov && ov.pools_refreshed > 0 ? "LIVE_ANALYST" : "SEEDED_SNAPSHOT",
    },
    attribution: "Data by CoinGecko API",
  };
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

export async function computeBasis(tradeUSD = 1000) {
  const seed = loadSeed();
  const size = Number.isFinite(tradeUSD) && tradeUSD > 0 ? Math.min(tradeUSD, 1_000_000) : 1000;

  const candidates = seed.pools.filter((p) => p.coingecko_coin_id);

  // Three live sources resolved in parallel: CoinGecko DEX spot, CoinGecko
  // global cross-venue reference, and Solana mainnet mint forensics.
  const [ov, liveRefs, safety] = await Promise.all([
    getLiveOverlay(),
    getLiveRefPrices(),
    getMintSafety(candidates.map((p) => p.base_mint)),
  ]);

  // Cross-pool consensus guard. A single venue printing a price far off the
  // median of every other Solana pool for the same asset is a broken quote,
  // not a 400 bps gift. Without this a scanner "finds" 4% risk-free arb on SOL.
  const livePrices = new Map<string, number[]>();
  for (const raw of candidates) {
    const { pool } = applyOverlay(raw, ov);
    if (pool.price_usd <= 0) continue;
    const bucket = livePrices.get(raw.coingecko_coin_id) || [];
    bucket.push(pool.price_usd);
    livePrices.set(raw.coingecko_coin_id, bucket);
  }
  const medianPrice = new Map<string, number>();
  for (const [id, arr] of livePrices) {
    if (arr.length < 3) continue;
    const sorted = arr.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    medianPrice.set(id, sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
  }

  const opps = [];
  let onChainVerified = 0;
  let blockedByOnChainRisk = 0;
  let quoteOutliers = 0;

  for (const raw of candidates) {
    const { pool: p, is_live } = applyOverlay(raw, ov);
    if (p.price_usd <= 0) continue;

    // Reference price: live CoinGecko global cross-venue VWAP when available,
    // otherwise the trust-filtered ticker VWAP from the frozen snapshot.
    const tks = seed.reference_tickers?.[p.coingecko_coin_id] || [];
    let sumPV = 0;
    let sumV = 0;
    let topVenue = "";
    let topVol = 0;
    let venuesUsed = 0;
    for (const tk of tks) {
      if (tk.is_stale || tk.is_anomaly || tk.trust_score?.toLowerCase() === "red") continue;
      if (tk.volume_usd < 1000 || tk.last_usd <= 0) continue;
      const target = (tk.target || "").toUpperCase().trim();
      if (!["USD", "USDT", "USDC", "FDUSD", "PYUSD"].includes(target)) continue;
      sumPV += tk.last_usd * tk.volume_usd;
      sumV += tk.volume_usd;
      venuesUsed++;
      if (tk.volume_usd > topVol) {
        topVol = tk.volume_usd;
        topVenue = tk.market_name;
      }
    }

    const live = liveRefs?.[p.coingecko_coin_id];
    let refPrice: number;
    let refSource: string;
    let refIsLive: boolean;
    if (live && live.price_usd > 0) {
      refPrice = live.price_usd;
      refSource = "CoinGecko global cross-venue VWAP (live)";
      refIsLive = true;
    } else if (sumV > 0) {
      refPrice = sumPV / sumV;
      refSource = `Trust-filtered ticker VWAP across ${venuesUsed} venues (snapshot)`;
      refIsLive = false;
    } else {
      continue;
    }

    const signedBps = ((refPrice - p.price_usd) / p.price_usd) * 10000;
    const grossAbs = Math.abs(signedBps);
    if (!Number.isFinite(grossAbs) || grossAbs > 5000) continue;

    const slip = calcSlippageBps(size, p.reserve_usd);
    const netBps = grossAbs - slip - 12;

    const consensus = medianPrice.get(p.coingecko_coin_id);
    const deviationBps = consensus && consensus > 0 ? Math.abs(((p.price_usd - consensus) / consensus) * 10000) : 0;
    const quoteOutlier = Boolean(consensus) && deviationBps > OUTLIER_VETO_BPS;
    if (quoteOutlier) quoteOutliers++;

    const sf = safety[p.base_mint] || unverifiedSafety(p.base_mint);
    if (sf.checked) onChainVerified++;

    // HARD RULE: an opportunity is only executable when Solana mainnet RPC
    // has actually confirmed the mint is non-custodial-safe. Unverified is
    // never treated as safe, and issuer-control extensions veto execution.
    const onChainClear = sf.checked && sf.risk_level === "SAFE";
    const profitable = netBps > 5 && p.reserve_usd >= 5000;
    const executable = profitable && onChainClear && !quoteOutlier;
    if (profitable && !onChainClear) blockedByOnChainRisk++;

    const direction = netBps > 5 ? (signedBps > 0 ? "BUY_SOLANA_DEX" : "SELL_SOLANA_DEX") : "NEUTRAL";

    opps.push({
      pool_address: p.pool_address,
      base_mint: p.base_mint,
      symbol: p.base_symbol,
      asset_class: p.asset_class,
      solana_dex: p.dex_id,
      solana_price_usd: round4(p.price_usd),
      solana_price_is_live: is_live,
      ref_venue: refIsLive ? "CoinGecko Global VWAP" : topVenue || "CoinGecko VWAP",
      ref_source: refSource,
      ref_price_is_live: refIsLive,
      ref_price_usd: round4(refPrice),
      gross_bps: round2(grossAbs),
      est_slippage_bps: round2(slip + 12),
      net_bps: round2(netBps),
      direction,
      reserve_usd: round2(p.reserve_usd),
      volume_24h_usd: round2(p.volume_24h_usd),
      gt_score: round2(p.gt_score),
      on_chain_checked: sf.checked,
      on_chain_risk_level: sf.risk_level,
      mint_authority_safe: sf.mint_authority_safe,
      freeze_authority_safe: sf.freeze_authority_safe,
      token_program: sf.token_program,
      issuer_control_context: p.asset_class === "tokenized_rwa" ? "regulated_issuer" : "permissionless",
      risky_extensions: sf.risky_extensions,
      risk_reasons: sf.risk_reasons,
      quote_outlier: quoteOutlier,
      deviation_from_consensus_bps: round2(deviationBps),
      consensus_price_usd: consensus ? round4(consensus) : null,
      executable,
      execution_blocked_reason: !profitable
        ? null
        : quoteOutlier
        ? `Quote outlier: this venue prints ${deviationBps.toFixed(0)} bps away from the median of every other Solana pool for this asset — a broken quote, not an edge`
        : !onChainClear
        ? sf.checked
          ? p.asset_class === "tokenized_rwa"
            ? `Not risk-free: regulated RWA issuer retains ${sf.risky_extensions.join(", ") || "mint/freeze"} control — custodial by design, so this spread carries issuer risk, not pure basis`
            : `On-chain veto (${sf.risk_level}): ${sf.risk_reasons[0] || "issuer retains control of this mint"}`
          : "On-chain veto: Solana mainnet RPC could not verify this mint"
        : null,
    });
  }

  opps.sort((a, b) => b.net_bps - a.net_bps);
  return {
    trade_size_usd: size,
    count: opps.length,
    opportunities: opps,
    integrity: {
      on_chain_verified: onChainVerified,
      on_chain_unverified: opps.length - onChainVerified,
      profitable_but_vetoed: blockedByOnChainRisk,
      quote_outliers_rejected: quoteOutliers,
      executable: opps.filter((o) => o.executable).length,
      rpc: (process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com").replace(/^https?:\/\//, ""),
    },
    data: {
      dex_price_refreshed_at: ov?.refreshed_at || null,
      snapshot_at: seed.generated_at,
      mode: ov && ov.pools_refreshed > 0 ? "LIVE_ANALYST" : "SEEDED_SNAPSHOT",
    },
    attribution: "Data by CoinGecko API",
  };
}

export async function getTokenIntel(mint: string) {
  const seed = loadSeed();
  const seedPool =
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

  const [ov, safetyMap] = await Promise.all([getLiveOverlay(), getMintSafety([mint])]);
  const onChain = safetyMap[mint] || unverifiedSafety(mint);
  const { pool: livePool, is_live: poolIsLive } = applyOverlay(seedPool, ov);
  const pool = livePool;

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

  // On-chain mint forensics outrank every market signal: an issuer that can
  // mint, freeze, pause or claw back makes price analysis irrelevant.
  //
  // But issuer control means two different things. On an anonymous long-tail
  // token it is a rug vector. On a regulated tokenized equity (xStocks, gold)
  // it is a compliance requirement — the position is custodial by design, not
  // trustless. Both are disclosed; only one is called a trap.
  const regulatedIssuer = pool.asset_class === "tokenized_rwa";
  if (!onChain.checked) {
    score -= 8;
    reasons.push("Solana mainnet RPC could not verify this mint — authority state is UNVERIFIED, not safe");
  } else if (onChain.risk_level === "HIGH_RISK") {
    score -= regulatedIssuer ? 12 : 30;
    if (regulatedIssuer) {
      reasons.push(
        "Custodial by design: this is a regulated tokenized RWA, so the issuer legitimately retains mint, freeze and clawback powers — " +
          "expected for compliance, but it means the position is NOT trustless and cannot be treated as risk-free basis"
      );
    }
    for (const r of onChain.risk_reasons) reasons.push(`On-chain: ${r}`);
  } else if (onChain.risk_level === "CAUTION") {
    score -= regulatedIssuer ? 6 : 14;
    for (const r of onChain.risk_reasons) reasons.push(`On-chain: ${r}`);
  } else {
    score += 12;
    reasons.push("On-chain verified: mint and freeze authority revoked, no issuer-control extensions");
  }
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
  // A regulated RWA is never labelled a trap purely for being custodial.
  const onChainVeto = onChain.checked && onChain.risk_level === "HIGH_RISK" && !regulatedIssuer;
  let verdict = "WATCH";
  if (clamped >= 78 && pool.status === "active" && !onChainVeto) verdict = "STRONG_BUY";
  else if (clamped >= 62 && pool.status === "active" && !onChainVeto) verdict = "ACCUMULATE";
  else if (clamped < 42 || pool.status !== "active" || onChainVeto) verdict = "AVOID_TRAP";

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
    on_chain_safety: onChain,
    data: {
      price_is_live: poolIsLive,
      refreshed_at: ov?.refreshed_at || null,
      snapshot_at: seed.generated_at,
    },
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

export async function getTelemetryPayload(force = false) {
  const seed = loadSeed();
  const [ov, mintSafety] = await Promise.all([
    getLiveOverlay(force),
    getMintSafety(seed.pools.map((p) => p.base_mint), force),
  ]);
  const safeties = Object.values(mintSafety);
  const verified = safeties.filter((x) => x.checked);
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
      backend: ov && ov.pools_refreshed > 0 ? "live-coingecko-overlay + frozen-cohort-snapshot" : "frozen-cohort-snapshot",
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
    live: {
      // Spot state is refreshed from CoinGecko on every request (45s TTL).
      spot_refreshed_at: ov?.refreshed_at || null,
      pools_live: ov?.pools_refreshed || 0,
      spot_source: ov?.source || null,
      // The OHLCV cohort is DELIBERATELY frozen: a point-in-time cohort is
      // what makes the backtest survivorship-free. Freshness ≠ correctness here.
      cohort_snapshot_at: seed.generated_at,
      cohort_frozen_by_design: true,
    },
    on_chain: {
      rpc: (process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com").replace(/^https?:\/\//, ""),
      mints_verified: verified.length,
      mints_unverified: safeties.length - verified.length,
      high_risk: verified.filter((x) => x.risk_level === "HIGH_RISK").length,
      caution: verified.filter((x) => x.risk_level === "CAUTION").length,
      safe: verified.filter((x) => x.risk_level === "SAFE").length,
      token_2022: verified.filter((x) => x.token_program === "token-2022").length,
    },
    last_sync: ov?.refreshed_at || seed.generated_at,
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
      "GET /api/v3/onchain/networks/solana/pools/multi/{addresses} (live spot refresh)",
      "GET /api/v3/simple/price (live global cross-venue reference)",
      "GET /api/v3/key",
    ],
    on_chain_endpoints_used: [
      "Solana Mainnet JSON-RPC getMultipleAccounts (jsonParsed SPL/Token-2022 mint forensics)",
      "Jupiter v6 /quote + /swap (non-custodial unsigned transaction build)",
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
