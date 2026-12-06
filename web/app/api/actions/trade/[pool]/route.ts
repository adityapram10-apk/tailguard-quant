import { NextRequest, NextResponse } from "next/server";
import {
  buildJupiterSwapTx,
  isValidBase58Pubkey,
  loadSeed,
  solanaActionHeaders,
} from "@/lib/server-engine";

export async function OPTIONS() {
  return new NextResponse(null, { status: 200, headers: solanaActionHeaders() });
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ pool: string }> }
) {
  const { pool } = await context.params;
  const seed = loadSeed();
  const found = seed.pools.find((p) => p.pool_address === pool);
  const symbol = found?.base_symbol || "SOL";
  const price = found?.price_usd || 0;
  const reserve = found?.reserve_usd || 0;

  return NextResponse.json(
    {
      type: "action",
      icon: "https://static.coingecko.com/s/coingecko-logo-8903d34ce19ca4be1c81f0db30e924154750d208683fad7ae6f2ce06c76d0a56.png",
      title: `TailGuard Quant — Basis Swap ${symbol}`,
      description: `Non-custodial Jupiter v6 Solana swap for ${symbol} (DEX Price: $${price.toFixed(4)} | Reserve: $${reserve.toFixed(0)}). Data by CoinGecko API.`,
      label: "Swap via Jupiter",
      links: {
        actions: [
          { label: "Swap $50 USDC", href: `/api/actions/trade/${pool}?amount=50` },
          { label: "Swap $250 USDC", href: `/api/actions/trade/${pool}?amount=250` },
          { label: "Swap $1,000 USDC", href: `/api/actions/trade/${pool}?amount=1000` },
        ],
      },
    },
    { headers: solanaActionHeaders() }
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ pool: string }> }
) {
  const { pool } = await context.params;
  try {
    const body = (await req.json()) as { account?: string };
    if (!body.account || !isValidBase58Pubkey(body.account)) {
      return NextResponse.json(
        { error: "invalid Solana account pubkey" },
        { status: 400, headers: solanaActionHeaders() }
      );
    }
    const rawAmt = Number(req.nextUrl.searchParams.get("amount") || "50");
    const amountUSD = Number.isFinite(rawAmt) && rawAmt >= 1 && rawAmt <= 50000 ? rawAmt : 50;
    const seed = loadSeed();
    const found = seed.pools.find((p) => p.pool_address === pool);
    const outMint = found?.base_mint || "So11111111111111111111111111111111111111112";
    const { swap_transaction } = await buildJupiterSwapTx(
      body.account,
      outMint,
      Math.round(amountUSD * 1_000_000)
    );
    return NextResponse.json(
      {
        type: "transaction",
        transaction: swap_transaction,
        message: `TailGuard Quant: Swap $${amountUSD.toFixed(0)} USDC via Jupiter v6 (Data by CoinGecko API)`,
      },
      { headers: solanaActionHeaders() }
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "failed to build swap transaction" },
      { status: 502, headers: solanaActionHeaders() }
    );
  }
}
