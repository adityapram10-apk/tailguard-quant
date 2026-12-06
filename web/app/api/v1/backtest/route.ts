import { NextRequest, NextResponse } from "next/server";
import { runDualBacktest, securityHeaders } from "@/lib/server-engine";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const res = runDualBacktest(body || {});
    return NextResponse.json(res, { headers: securityHeaders(false) });
  } catch {
    return NextResponse.json(
      { error: "invalid backtest request JSON" },
      { status: 400, headers: securityHeaders(false) }
    );
  }
}
