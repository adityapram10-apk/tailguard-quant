import { NextRequest, NextResponse } from "next/server";
import { buildJupiterSwapTx, isValidBase58Pubkey, securityHeaders } from "@/lib/server-engine";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      user_public_key?: string;
      output_mint?: string;
      amount_base_units?: number;
    };
    if (!body.user_public_key || !isValidBase58Pubkey(body.user_public_key)) {
      return NextResponse.json(
        { error: "invalid user_public_key" },
        { status: 400, headers: securityHeaders(true) }
      );
    }
    const outMint = body.output_mint || "So11111111111111111111111111111111111111112";
    const amount = body.amount_base_units && body.amount_base_units > 0 ? body.amount_base_units : 50_000_000;
    const res = await buildJupiterSwapTx(body.user_public_key, outMint, amount);
    return NextResponse.json(res, { headers: securityHeaders(true) });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "swap build failed" },
      { status: 502, headers: securityHeaders(true) }
    );
  }
}
