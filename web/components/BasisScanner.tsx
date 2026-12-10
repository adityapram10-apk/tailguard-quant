"use client";

import { useEffect, useState } from "react";
import { VersionedTransaction } from "@solana/web3.js";
import { AlertTriangle, Check, Copy, ExternalLink, HelpCircle, Radio, ShieldAlert, ShieldCheck, ShieldOff } from "lucide-react";
import {
  API_BASE,
  BasisOpportunity,
  BasisResponse,
  fetchBasis,
  requestJupiterSwapTx,
} from "@/lib/api";

/**
 * Four honest states. "Safe" is painted ONLY when Solana mainnet RPC
 * actually confirmed the mint is clean. Anything unverified stays grey.
 */
function SafetyBadge({ o }: { o: BasisOpportunity }) {
  const tip = (o.risk_reasons || []).join("\n") || "No on-chain detail available";

  if (!o.on_chain_checked) {
    return (
      <span
        title={tip}
        className="inline-flex items-center gap-1 rounded-full bg-[#2d3142] text-[#9aa4bb] px-2.5 py-0.5 text-[11px] font-semibold cursor-help"
      >
        <HelpCircle className="w-3 h-3" /> Unverified
      </span>
    );
  }
  if (o.on_chain_risk_level === "HIGH_RISK") {
    return (
      <span
        title={tip}
        className="inline-flex flex-col items-start gap-0.5 cursor-help"
      >
        <span className="inline-flex items-center gap-1 rounded-full bg-[#ea3943]/15 text-[#ff6b75] px-2.5 py-0.5 text-[11px] font-semibold">
          <ShieldAlert className="w-3 h-3" /> High Risk
        </span>
        {o.risky_extensions.length > 0 && (
          <span className="text-[9px] text-[#ff8a92] pl-1">
            {o.risky_extensions.slice(0, 2).join(" · ")}
          </span>
        )}
      </span>
    );
  }
  if (o.on_chain_risk_level === "CAUTION") {
    return (
      <span
        title={tip}
        className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 text-amber-300 px-2.5 py-0.5 text-[11px] font-semibold cursor-help"
      >
        <ShieldOff className="w-3 h-3" /> Active Auth
      </span>
    );
  }
  return (
    <span
      title={tip}
      className="inline-flex items-center gap-1 rounded-full bg-[#16c784]/15 text-[#16c784] px-2.5 py-0.5 text-[11px] font-semibold cursor-help"
    >
      <ShieldCheck className="w-3 h-3" /> RPC Verified
    </span>
  );
}

interface Props {
  initialOpps: BasisOpportunity[];
  walletPubkey: string | null;
  onConnectWallet: () => Promise<void>;
}

export function BasisScanner({ initialOpps, walletPubkey, onConnectWallet }: Props) {
  const [tradeUSD, setTradeUSD] = useState(1000);
  const [loading, setLoading] = useState(false);
  const [opps, setOpps] = useState<BasisOpportunity[]>(initialOpps);
  const [meta, setMeta] = useState<BasisResponse["integrity"] | null>(null);
  const [dataMeta, setDataMeta] = useState<BasisResponse["data"] | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [copiedPool, setCopiedPool] = useState<string | null>(null);

  const list = opps.length > 0 ? opps : initialOpps;

  const reload = async (size = tradeUSD) => {
    setLoading(true);
    try {
      const res = await fetchBasis(size);
      setOpps(res.opportunities || []);
      setMeta(res.integrity || null);
      setDataMeta(res.data || null);
    } catch (e) {
      setStatusMsg(e instanceof Error ? e.message : "Failed to refresh basis");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void reload(tradeUSD);
    }, 180);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeUSD]);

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
            <div className="text-xs text-[#808a9d] flex items-center gap-2">
              <span>Simulated Order Size:</span>
              <span className="font-bold text-white font-num">${tradeUSD.toLocaleString()}</span>
              {loading && <span className="text-[11px] text-[#6188ff]">Updating live...</span>}
            </div>
            <input
              type="range"
              min={250}
              max={25000}
              step={250}
              value={tradeUSD}
              onChange={(e) => setTradeUSD(Number(e.target.value))}
              className="w-64 accent-[#3861fb] mt-1.5 cursor-pointer"
            />
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-[#808a9d]">
            Solana DEX spot vs CoinGecko global cross-venue VWAP
          </div>
          {dataMeta?.dex_price_refreshed_at && (
            <div className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#16c784]">
              <Radio className="w-3 h-3 animate-pulse" /> Live spot ·{" "}
              {new Date(dataMeta.dex_price_refreshed_at).toLocaleTimeString()}
            </div>
          )}
        </div>
      </div>

      {meta && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="rounded-lg bg-[#16c784]/10 text-[#16c784] px-2.5 py-1 font-semibold">
            {meta.on_chain_verified} mints verified on {meta.rpc}
          </span>
          {meta.quote_outliers_rejected > 0 && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-amber-400/10 text-amber-300 px-2.5 py-1 font-semibold">
              <AlertTriangle className="w-3 h-3" />
              {meta.quote_outliers_rejected} broken venue quote{meta.quote_outliers_rejected > 1 ? "s" : ""} rejected
            </span>
          )}
          {meta.profitable_but_vetoed > 0 && (
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#ea3943]/10 text-[#ff6b75] px-2.5 py-1 font-semibold">
              <AlertTriangle className="w-3 h-3" />
              {meta.profitable_but_vetoed} profitable spread{meta.profitable_but_vetoed > 1 ? "s" : ""} vetoed by on-chain risk
            </span>
          )}
          <span className="rounded-lg bg-[#222531] text-[#9aa4bb] px-2.5 py-1">
            {meta.executable} executable · {meta.on_chain_unverified} unverified
          </span>
        </div>
      )}

      {meta && meta.executable === 0 && list.length > 0 && (
        <div className="rounded-xl border border-[#222531] bg-[#171924] px-4 py-3 text-xs leading-relaxed text-[#9aa4bb]">
          <span className="font-semibold text-[#e6e9f0]">
            No spread on the tape clears every gate right now — and that is the finding, not a fault.
          </span>{" "}
          Each row below carries the gate it failed: a venue quoting far from the cross-pool median
          is a broken quote rather than an edge, a mint whose issuer still holds mint, freeze or
          permanent-delegate control carries issuer risk rather than pure basis, and a mint Solana
          Mainnet could not confirm stays unverified. A scanner that always has something to sell
          you is the one worth distrusting.
        </div>
      )}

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
                    {o.quote_outlier && (
                      <div
                        className="mt-1 inline-flex items-center gap-1 rounded bg-amber-400/15 text-amber-300 px-1.5 py-0.5 text-[9px] font-bold"
                        title={o.execution_blocked_reason || ""}
                      >
                        <AlertTriangle className="w-2.5 h-2.5" />
                        BROKEN QUOTE · {o.deviation_from_consensus_bps.toFixed(0)} BPS OFF MEDIAN
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right font-semibold text-white">
                    <div className="inline-flex items-center gap-1">
                      {o.quote_outlier ? (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-amber-400"
                          title={`Broken quote: ${o.deviation_from_consensus_bps.toFixed(0)} bps from the cross-pool median of $${o.consensus_price_usd ?? 0}`}
                        />
                      ) : (
                        o.solana_price_is_live && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#16c784] animate-pulse" title="Live CoinGecko on-chain spot" />
                        )
                      )}
                      ${o.solana_price_usd.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right text-[#cfd6e4]">
                    <div>
                      ${o.ref_price_usd.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                    </div>
                    <div className="text-[10px] text-[#808a9d]" title={o.ref_source}>
                      {o.ref_venue}
                      {o.ref_price_is_live ? " · live" : " · snapshot"}
                    </div>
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
                    <SafetyBadge o={o} />
                  </td>
                  <td className="py-3.5 pl-3 pr-5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => handleSwap(o)}
                        disabled={!o.executable}
                        title={o.execution_blocked_reason || "Build a non-custodial Jupiter v6 swap"}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                          o.executable
                            ? "bg-[#3861fb] hover:bg-[#4c72ff] text-white cursor-pointer"
                            : "bg-[#222531] text-[#6b7280] cursor-not-allowed"
                        }`}
                      >
                        {o.executable ? (
                          <>
                            <ExternalLink className="w-3 h-3" /> Swap
                          </>
                        ) : (
                          <>
                            <ShieldAlert className="w-3 h-3" /> Vetoed
                          </>
                        )}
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
