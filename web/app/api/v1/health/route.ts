import { NextResponse } from "next/server";
import { getMode, getTelemetryPayload, securityHeaders } from "@/lib/server-engine";

export async function GET() {
  const t = await getTelemetryPayload();
  return NextResponse.json(
    {
      status: "ok",
      service: "tailguard-quant",
      mode: getMode(),
      attribution: "Data by CoinGecko API",
      store: t.store,
      timestamp: new Date().toISOString(),
    },
    { headers: securityHeaders(false) }
  );
}
