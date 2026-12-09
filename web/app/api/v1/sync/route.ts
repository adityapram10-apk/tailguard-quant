import { NextResponse } from "next/server";
import { getLiveOverlay, getMintSafety, getTelemetryPayload, loadSeed, securityHeaders } from "@/lib/server-engine";

export const dynamic = "force-dynamic";

/**
 * Forces a real refresh: bypasses the TTL cache, re-pulls live spot state
 * from CoinGecko and re-verifies every mint against Solana mainnet RPC.
 * Exposed as POST (operator button) and GET (Vercel Cron keep-warm).
 */
async function runSync() {
  const seed = loadSeed();
  const [ov, safety, t] = await Promise.all([
    getLiveOverlay(true),
    getMintSafety(seed.pools.map((p) => p.base_mint), true),
    getTelemetryPayload(true),
  ]);
  const verified = Object.values(safety).filter((x) => x.checked);

  return {
    ok: true,
    live_pools_refreshed: ov?.pools_refreshed || 0,
    cohort_pools: t.store.pools_count,
    cohort_candles: t.store.candles_count,
    mints_verified_on_chain: verified.length,
    high_risk_mints: verified.filter((x) => x.risk_level === "HIGH_RISK").length,
    mode: t.config.mode,
    store: t.store,
    live: t.live,
    on_chain: t.on_chain,
    synced_at: new Date().toISOString(),
  };
}

export async function POST() {
  return NextResponse.json(await runSync(), { headers: securityHeaders(true) });
}

export async function GET() {
  return NextResponse.json(await runSync(), { headers: securityHeaders(true) });
}
