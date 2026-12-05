"use client";

import { useEffect, useState } from "react";
import { VersionedTransaction } from "@solana/web3.js";
import { Check, Copy, ExternalLink, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";
import {
  API_BASE,
  BasisOpportunity,
  fetchBasis,
  requestJupiterSwapTx,
} from "@/lib/api";
import { CoinGeckoBadge } from "./CoinGeckoBadge";

interface Props {
  walletPubkey: string | null;
  onConnectWallet: () => Promise<void>;
}

export function BasisScanner({ walletPubkey, onConnectWallet }: Props) {
  const [tradeUSD, setTradeUSD] = useState(1000);
  const [loading, setLoading] = useState(false);
  const [opps, setOpps] = useState<BasisOpportunity[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedPool, setCopiedPool] = useState<string | null>(null);

  const load = async (size = tradeUSD) => {
    setLoading(true);
    try {
      const res = await fetchBasis(size);
      setOpps(res.opportunities || []);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : "Failed to load basis scanner");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(1000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      let pubkey = walletPubkey;
      if (!pubkey) {
        await onConnectWallet();
        return;
      }
      setStatusMsg(`Building unsigned Jupiter v6 swap tx for ${opp.symbol}...`);
      const { swap_transaction } = await requestJupiterSwapTx({
        user_public_key: pubkey,
        output_mint: opp.base_mint,
        amount_base_units: Math.round(Math.min(tradeUSD, 50) * 1_000_000),
      });

      const provider = (window as unknown as { solana?: { signAndSendTransaction?: (tx: VersionedTransaction) => Promise<{ signature: string }> } }).solana;
      if (!provider?.signAndSendTransaction) {
        setStatusMsg("Unsigned Jupiter v6 transaction ready (connect Phantom/Solflare to sign).");
        return;
      }
      const bytes = Uint8Array.from(atob(swap_transaction), (c) => c.charCodeAt(0));
      const tx = VersionedTransaction.deserialize(bytes);
      const { signature } = await provider.signAndSendTransaction(tx);
      setStatusMsg(`Submitted Solana transaction: ${signature}`);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : "Swap aborted or unavailable");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-slate-400">
              Execution Trade Size: <span className="font-mono-num text-slate-100">${tradeUSD.toLocaleString()}</span>
            </label>
            <input
              type="range"
              min={250}
              max={25000}
              step={250}
              value={tradeUSD}
              onChange={(e) => setTradeUSD(Number(e.target.value))}
              className="w-56 accent-emerald-400 mt-1"
            />
          </div>
          <button
            onClick={() => load(tradeUSD)}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-[#182436] hover:bg-[#22334c] border border-[#2c3f5c] px-3.5 py-2 text-xs font-medium text-slate-100 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Recalculate Net Basis
          </button>
        </div>
        <CoinGeckoBadge compact />
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200 font-mono-num">
          {statusMsg}
        </div>
      )}

      <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0a0f17] text-slate-400 uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3">Asset / DEX</th>
                <th className="px-4 py-3 text-right">Solana DEX ($)</th>
                <th className="px-4 py-3 text-right">Global Ref ($)</th>
                <th className="px-4 py-3 text-right">Gross Basis</th>
                <th className="px-4 py-3 text-right">Slippage + Fee</th>
                <th className="px-4 py-3 text-right">Net Basis</th>
                <th className="px-4 py-3">Solana SPL Safety</th>
                <th className="px-4 py-3 text-right">Execution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a2434] font-mono-num">
              {opps.map((o) => (
                <tr key={o.pool_address} className="hover:bg-[#141d2b]">
                  <td className="px-4 py-3 font-sans">
                    <div className="font-semibold text-slate-100">{o.symbol}</div>
                    <div className="text-[11px] text-slate-400">
                      {o.solana_dex} · GT {o.gt_score.toFixed(0)} · TVL ${(o.reserve_usd / 1e6).toFixed(2)}M
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-slate-200">
                    ${o.solana_price_usd.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300">
                    <div>${o.ref_price_usd.toLocaleString(undefined, { maximumFractionDigits: 4 })}</div>
                    <div className="text-[10px] text-slate-500 font-sans">{o.ref_venue}</div>
                  </td>
                  <td className="px-4 py-3 text-right text-slate-200">
                    {o.gross_bps.toFixed(1)} bps
                  </td>
                  <td className="px-4 py-3 text-right text-amber-300">
                    -{o.est_slippage_bps.toFixed(1)} bps
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-bold ${
                      o.net_bps > 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {o.net_bps > 0 ? "+" : ""}
                    {o.net_bps.toFixed(1)} bps
                  </td>
                  <td className="px-4 py-3 font-sans">
                    {o.mint_authority_safe && o.freeze_authority_safe ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 text-emerald-300 px-2 py-0.5 text-[11px]">
                        <ShieldCheck className="w-3.5 h-3.5" /> Revoked
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 text-amber-300 px-2 py-0.5 text-[11px]">
                        <ShieldOff className="w-3.5 h-3.5" /> Authority Active
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-sans">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => handleSwap(o)}
                        className="inline-flex items-center gap-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" /> Swap
                      </button>
                      <button
                        onClick={() => handleCopyBlink(o.pool_address)}
                        className="inline-flex items-center gap-1 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-200 px-2 py-1 text-[11px] cursor-pointer"
                        title="Copy Solana Action / Blink URL"
                      >
                        {copiedPool === o.pool_address ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        Blink
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {opps.length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400 font-sans">
                    No cross-venue pairs loaded yet. Click Sync Live Cohort in Telemetry tab.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
