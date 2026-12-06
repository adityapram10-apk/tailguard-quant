import { NextRequest, NextResponse } from "next/server";
import { cgGet, getCGKey, isValidBase58Pubkey, securityHeaders } from "@/lib/server-engine";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ address: string }> }
) {
  const { address } = await context.params;
  if (!isValidBase58Pubkey(address)) {
    return NextResponse.json(
      { error: "invalid Solana wallet address (must be valid base58)" },
      { status: 400, headers: securityHeaders(true) }
    );
  }
  if (!getCGKey()) {
    return NextResponse.json(
      {
        address,
        mode: "SEEDED_SNAPSHOT",
        note: "Set COINGECKO_API_KEY in Vercel Environment Variables for live /onchain/wallets/{address}/pnl",
      },
      { headers: securityHeaders(true) }
    );
  }
  try {
    const raw = await cgGet<Record<string, unknown>>(
      `/onchain/wallets/${encodeURIComponent(address)}/pnl?networks=solana`,
      60_000
    );
    return NextResponse.json(
      { address, raw_summary: raw },
      { headers: securityHeaders(true) }
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "upstream wallet PnL error" },
      { status: 502, headers: securityHeaders(true) }
    );
  }
}
