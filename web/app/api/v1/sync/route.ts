import { NextResponse } from "next/server";
import { getTelemetryPayload, securityHeaders } from "@/lib/server-engine";

export async function POST() {
  const t = await getTelemetryPayload();
  return NextResponse.json(
    {
      synced_pools: t.store.pools_count,
      synced_candles: t.store.candles_count,
      store: t.store,
      synced_at: new Date().toISOString(),
    },
    { headers: securityHeaders(true) }
  );
}
