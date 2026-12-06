import { NextRequest, NextResponse } from "next/server";
import { getTokenIntel, isValidBase58Pubkey, securityHeaders } from "@/lib/server-engine";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ mint: string }> }
) {
  const { mint } = await context.params;
  if (!isValidBase58Pubkey(mint)) {
    return NextResponse.json(
      { error: "invalid Solana token mint address" },
      { status: 400, headers: securityHeaders(false) }
    );
  }
  const data = await getTokenIntel(mint);
  return NextResponse.json(data, { headers: securityHeaders(false) });
}
