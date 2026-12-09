import { NextRequest, NextResponse } from "next/server";
import { computeBasis, securityHeaders } from "@/lib/server-engine";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("trade_usd");
  const tradeUSD = raw ? Number(raw) : 1000;
  return NextResponse.json(await computeBasis(tradeUSD), {
    headers: securityHeaders(false),
  });
}
