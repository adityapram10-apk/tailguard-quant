"use client";

import { useState } from "react";
import { VersionedTransaction } from "@solana/web3.js";
import { Check, Copy, ExternalLink, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";
import {
  API_BASE,
  BasisOpportunity,
  fetchBasis,
  requestJupiterSwapTx,
} from "@/lib/api";

interface Props {
  initialOpps: BasisOpportunity[];
  walletPubkey: string | null;
  onConnectWallet: () => Promise<void>;
}

export function BasisScanner({ initialOpps, walletPubkey, onConnectWallet }: Props) {
  const [tradeUSD, setTradeUSD] = useState(1000);
  const [loading, setLoading] = useState(false);
  const [opps, setOpps] = useState<BasisOpportunity[]>(initialOpps);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedPool, setCopiedPool] = useState<string | null>(null);

  const list = opps.length > 0 ? opps : initialOpps;

  const reload = async (size = tradeUSD) => {
    setLoading(true);
    try {
      const res = await fetchBasis(size);
      setOpps(res.opportunities || []);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : "Failed to refresh basis");
    } finally {
      setLoading(false);
    }
  };

  const handleCopyBlink = (poolAddr: string) => {
    const blinkURL = `https://dial.to/?action=solana-action:${encodeURIComponent(
      `${API_BASE}/api/actions/trade/${poolAddr}`
    )}`;
    void navigator.clipboard.writeText(blinkURL);
    setCopiedPool(poolAddr);
    setTimeout(() => setCopiedPool(null), 2000);
  };

  const handleSwap = async (opp: BasisOpportunity) => {
    try {
      if (!walletPubkey) {
        await onConnectWallet();
        return;
      }
      setStatusMsg(`Building unsigned Jupiter v6 swap tx for ${opp.symbol}...`);
      const { swap_transaction } = await requestJupiterSwapTx({
        user_public_key: walletPubkey,
        output_mint: opp.base_mint,
        amount_base_units: Math.round(Math.min(tradeUSD, 50) * 1_000_000),
      });
      const provider = (
        window as unknown as {
          solana?: {
            signAndSendTransaction?: (tx: VersionedTransaction) => Promise<{ signature: string }>;
          };
        }
      ).solana;
      if (!provider?.signAndSendTransaction) {
        setStatusMsg("Unsigned Jupiter v6 transaction built (connect Phantom/Solflare to sign).");
        return;
      }
      const bytes = Uint8Array.from(atob(swap_transaction), (c) => c.charCodeAt(0));
      const tx = VersionedTransaction.deserialize(bytes);
      const { signature } = await provider.signAndSendTransaction(tx);
      setStatusMsg(`Submitted Solana transaction: ${signature}`);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : "Swap cancelled");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#222531] bg-[#171924] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-xs text-[#808a9d]">
              Simulated Order Size:{" "}
              <span className="font-bold text-white font-num">${tradeUSD.toLocaleString()}</span>
            </div>
            <input
              type="range"
              min={250}
              max={25000}
              step={250}
              value={tradeUSD}
              onChange={(e) => setTradeUSD(Number(e.target.value))}
              className="w-56 accent-[#3861fb] mt-1"
            />
          </div>
          <button
            onClick={() => reload(tradeUSD)}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#3861fb] hover:bg-[#4c72ff] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Recalculate Spreads
          </button>
        </div>
        <div className="text-xs text-[#808a9d]">
          Comparing Solana DEX pools vs CoinGecko Global CEX VWAP
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[#3861fb]/40 bg-[#3861fb]/10 px-4 py-2.5 text-xs text-[#b8c7ff]">
          {statusMsg}
        </div>
      )}

      <div className="rounded-2xl border border-[#222531] bg-[#171924] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm font-num">
            <thead className="border-b border-[#222531] text-[11px] uppercase text-[#808a9d]">
              <tr>
                <th className="py-3 pl-5 pr-3">Asset / DEX</th>
                <th className="py-3 px-3 text-right">Solana DEX</th>
                <th className="py-3 px-3 text-right">Global CEX Ref</th>
                <th className="py-3 px-3 text-right">Gross Basis</th>
                <th className="py-3 px-3 text-right">Slippage + Fee</th>
                <th className="py-3 px-3 text-right">Net Basis</th>
                <th className="py-3 px-3">SPL Safety</th>
                <th className="py-3 pl-3 pr-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222531]">
              {list.map((o) => (
                <tr key={o.pool_address} className="hover:bg-[#1e2130]">
                  <td className="py-3.5 pl-5 pr-3">
                    <div className="font-bold text-white">{o.symbol}</div>
                    <div className="text-[11px] text-[#808a9d]">
                      {o.solana_dex} · TVL ${(o.reserve_usd / 1e6).toFixed(2)}M
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right font-semibold text-white">
                    ${o.solana_price_usd.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                  </td>
                  <td className="py-3.5 px-3 text-right text-[#cfd6e4]">
                    <div>
                      ${o.ref_price_usd.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                    </div>
                    <div className="text-[10px] text-[#808a9d]">{o.ref_venue}</div>
                  </td>
                  <td className="py-3.5 px-3 text-right text-[#cfd6e4]">
                    {o.gross_bps.toFixed(1)} bps
                  </td>
                  <td className="py-3.5 px-3 text-right text-amber-300">
                    -{o.est_slippage_bps.toFixed(1)} bps
                  </td>
                  <td
                    className={`py-3.5 px-3 text-right font-bold ${
                      o.net_bps > 0 ? "text-[#16c784]" : "text-[#ea3943]"
                    }`}
                  >
                    {o.net_bps > 0 ? "+" : ""}
                    {o.net_bps.toFixed(1)} bps
                  </td>
                  <td className="py-3.5 px-3">
                    {o.mint_authority_safe && o.freeze_authority_safe ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#16c784]/15 text-[#16c784] px-2.5 py-0.5 text-[11px] font-semibold">
                        <ShieldCheck className="w-3 h-3" /> Safe
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 text-amber-300 px-2.5 py-0.5 text-[11px] font-semibold">
                        <ShieldOff className="w-3 h-3" /> Active Auth
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 pl-3 pr-5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => handleSwap(o)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#3861fb] hover:bg-[#4c72ff] text-white px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" /> Swap
                      </button>
                      <button
                        onClick={() => handleCopyBlink(o.pool_address)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#222531] hover:bg-[#2d3142] text-[#cfd6e4] px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                      >
                        {copiedPool === o.pool_address ? (
                          <Check className="w-3 h-3 text-[#16c784]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        Blink
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
