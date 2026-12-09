import { NextRequest, NextResponse } from "next/server";
import {
  applyOverlay,
  buildJupiterSwapTx,
  getLiveOverlay,
  getMintSafety,
  isValidBase58Pubkey,
  loadSeed,
  solanaActionHeaders,
  unverifiedSafety,
} from "@/lib/server-engine";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return new NextResponse(null, { status: 200, headers: solanaActionHeaders() });
}

const WSOL = "So11111111111111111111111111111111111111112";

/** Short, user-facing disclosure built from real mainnet RPC state. */
function disclosure(risk: string, reasons: string[], checked: boolean): string {
  if (!checked) return "⚠ On-chain mint state UNVERIFIED (Solana RPC unreachable) — treat as unsafe.";
  if (risk === "HIGH_RISK") return `⛔ HIGH RISK — ${reasons[0] || "issuer retains control of this mint"}`;
  if (risk === "CAUTION") return `⚠ CAUTION — ${reasons[0] || "mint or freeze authority is still live"}`;
  return "✅ Mainnet-verified: mint & freeze authority revoked, no issuer-control extensions.";
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ pool: string }> }
) {
  const { pool } = await context.params;
  const seed = loadSeed();
  const raw = seed.pools.find((p) => p.pool_address === pool);

  const [ov, safetyMap] = await Promise.all([
    getLiveOverlay(),
    getMintSafety(raw ? [raw.base_mint] : []),
  ]);
  const found = raw ? applyOverlay(raw, ov).pool : null;
  const sf = raw ? safetyMap[raw.base_mint] || unverifiedSafety(raw.base_mint) : null;

  const symbol = found?.base_symbol || "SOL";
  const price = found?.price_usd || 0;
  const reserve = found?.reserve_usd || 0;
  const note = sf ? disclosure(sf.risk_level, sf.risk_reasons, sf.checked) : "";
  const risky = sf?.risky_extensions?.length ? ` Issuer powers detected: ${sf.risky_extensions.join(", ")}.` : "";

  return NextResponse.json(
    {
      type: "action",
      icon: "https://static.coingecko.com/s/coingecko-logo-8903d34ce19ca4be1c81f0db30e924154750d208683fad7ae6f2ce06c76d0a56.png",
      title: `TailGuard Quant — Basis Swap ${symbol}`,
      description:
        `${note}${risky}\n\n` +
        `Non-custodial Jupiter v6 Solana swap for ${symbol} ` +
        `(live DEX price $${price.toFixed(4)} · reserve $${reserve.toFixed(0)}). Data by CoinGecko API.`,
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
    const outMint = found?.base_mint || WSOL;

    const safetyMap = await getMintSafety([outMint]);
    const sf = safetyMap[outMint] || unverifiedSafety(outMint);

    const { swap_transaction } = await buildJupiterSwapTx(
      body.account,
      outMint,
      Math.round(amountUSD * 1_000_000)
    );
    return NextResponse.json(
      {
        type: "transaction",
        transaction: swap_transaction,
        // The wallet shows this string before the user signs. It carries the
        // real on-chain verdict, not a marketing line.
        message:
          `${disclosure(sf.risk_level, sf.risk_reasons, sf.checked)} — ` +
          `Swap $${amountUSD.toFixed(0)} USDC via Jupiter v6 (Data by CoinGecko API)`,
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
