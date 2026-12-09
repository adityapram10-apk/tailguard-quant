"use client";

import { useEffect, useState } from "react";
import { X, ExternalLink, TrendingUp, Users, Activity, ShieldAlert, ShieldCheck, HelpCircle, Lock } from "lucide-react";
import { fetchTokenIntel, PoolWithSpark, TokenIntelResponse } from "@/lib/api";
import { CoinGeckoBadge } from "./CoinGeckoBadge";

function shortAddr(a: string): string {
  if (!a || a.length < 10) return a;
  return `${a.slice(0, 4)}...${a.slice(-4)}`;
}

function fmtUSD(v: number): string {
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (Math.abs(v) >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  return `$${v.toFixed(2)}`;
}

function fmtRelTime(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  const clock = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  if (diffSec < 60) return `${diffSec}s ago · ${clock}`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago · ${clock}`;
  return `${Math.floor(diffSec / 3600)}h ago · ${clock}`;
}

export function TokenIntelDrawer({
  pool,
  onClose,
  onJumpBasis,
}: {
  pool: PoolWithSpark | null;
  onClose: () => void;
  onJumpBasis: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [intel, setIntel] = useState<TokenIntelResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!pool) return;
    setLoading(true);
    setErr(null);
    setIntel(null);
    fetchTokenIntel(pool.base_mint)
      .then((d) => setIntel(d))
      .catch((e) => setErr(e instanceof Error ? e.message : "Failed to load whale intel"))
      .finally(() => setLoading(false));
  }, [pool]);

  if (!pool) return null;

  const verdictStyle = (v: string) => {
    if (v === "STRONG_BUY" || v === "ACCUMULATE") {
      return "bg-[#16c784]/15 border-[#16c784]/40 text-[#16c784]";
    }
    if (v === "AVOID_TRAP") {
      return "bg-[#ea3943]/15 border-[#ea3943]/40 text-[#ea3943]";
    }
    return "bg-[#3861fb]/15 border-[#3861fb]/40 text-[#7fa0ff]";
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl bg-[#0d1421] border-l border-[#222531] h-full overflow-y-auto p-6 space-y-5 shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#222531] pb-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-xl font-extrabold text-white">{pool.base_symbol}</h2>
              <span className="text-xs px-2 py-0.5 rounded bg-[#222531] text-[#a1a7bb] uppercase">
                {pool.dex_id}
              </span>
              <CoinGeckoBadge compact />
            </div>
            <div className="text-xs text-[#808a9d] font-mono-num mt-1">
              Mint: {pool.base_mint}
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 bg-[#171924] hover:bg-[#222531] text-[#a1a7bb] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading && (
          <div className="py-16 text-center text-sm text-[#808a9d]">
            Fetching live Whale Holders, Smart-Money Traders &amp; DEX Flow from CoinGecko Analyst API...
          </div>
        )}

        {err && (
          <div className="rounded-xl border border-[#ea3943]/40 bg-[#ea3943]/10 p-4 text-xs text-[#ff8b92]">
            {err}
          </div>
        )}

        {intel && (
          <>
            {/* Decision & Actionable Profit Solution Card */}
            <div className={`rounded-2xl border p-5 space-y-3 ${verdictStyle(intel.signal.verdict)}`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold opacity-80">
                    TailGuard Automated Decision
                  </div>
                  <div className="text-2xl font-extrabold tracking-tight mt-0.5">
                    {intel.signal.verdict.replace("_", " ")}
                  </div>
                </div>
                <div className="text-right font-num">
                  <div className="text-[11px] uppercase opacity-80">Alpha Score</div>
                  <div className="text-3xl font-extrabold">{intel.signal.alpha_score}/100</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-xs font-num text-white">
                <div>
                  <div className="text-[10px] text-[#a1a7bb]">Max Safe Order (&lt;1% Slip)</div>
                  <div className="font-bold text-sm mt-0.5">
                    {intel.signal.max_safe_order_usd > 0
                      ? fmtUSD(intel.signal.max_safe_order_usd)
                      : "$0 (Do Not Enter)"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#a1a7bb]">Top-10 Whale Share</div>
                  <div className="font-bold text-sm mt-0.5">
                    {intel.signal.top10_concentration_pct.toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#a1a7bb]">Live Buy Pressure</div>
                  <div className="font-bold text-sm mt-0.5">
                    {intel.signal.buy_pressure_pct.toFixed(0)}% Buy
                  </div>
                </div>
              </div>

              {intel.signal.action_reasons?.length > 0 && (
                <ul className="space-y-1 text-xs text-[#e6edf7] pt-1">
                  {intel.signal.action_reasons.map((r, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span>•</span>
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="pt-2 flex gap-2">
                <button
                  onClick={() => {
                    onClose();
                    onJumpBasis();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#3861fb] hover:bg-[#4c72ff] text-white px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  <TrendingUp className="w-3.5 h-3.5" /> Execute / Check Cross-Venue Spread
                </button>
              </div>
            </div>

            {/* Solana Mainnet SPL / Token-2022 Mint Forensics (live RPC) */}
            {(() => {
              const sf = intel.on_chain_safety;
              const tone = !sf?.checked
                ? { box: "border-[#2d3142] bg-[#1b1e2b]", text: "text-[#9aa4bb]", Icon: HelpCircle, label: "UNVERIFIED" }
                : sf.risk_level === "HIGH_RISK"
                ? { box: "border-[#ea3943]/40 bg-[#ea3943]/10", text: "text-[#ff6b75]", Icon: ShieldAlert, label: "HIGH RISK" }
                : sf.risk_level === "CAUTION"
                ? { box: "border-amber-400/40 bg-amber-400/10", text: "text-amber-300", Icon: ShieldAlert, label: "CAUTION" }
                : { box: "border-[#16c784]/40 bg-[#16c784]/10", text: "text-[#16c784]", Icon: ShieldCheck, label: "RPC VERIFIED SAFE" };
              const Icon = tone.Icon;
              return (
                <div className={`rounded-2xl border p-4 space-y-3 ${tone.box}`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Lock className="w-4 h-4 text-[#3861fb]" /> Solana Mainnet Mint Forensics
                    </span>
                    <span className={`inline-flex items-center gap-1 text-[11px] font-extrabold ${tone.text}`}>
                      <Icon className="w-3.5 h-3.5" /> {tone.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs font-num">
                    <div>
                      <div className="text-[10px] text-[#a1a7bb]">Mint Authority</div>
                      <div className={`font-bold mt-0.5 ${sf?.checked ? (sf.mint_authority_safe ? "text-[#16c784]" : "text-[#ff6b75]") : "text-[#9aa4bb]"}`}>
                        {!sf?.checked ? "Unknown" : sf.mint_authority_safe ? "Revoked" : shortAddr(sf.mint_authority || "")}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#a1a7bb]">Freeze Authority</div>
                      <div className={`font-bold mt-0.5 ${sf?.checked ? (sf.freeze_authority_safe ? "text-[#16c784]" : "text-[#ff6b75]") : "text-[#9aa4bb]"}`}>
                        {!sf?.checked ? "Unknown" : sf.freeze_authority_safe ? "Revoked" : shortAddr(sf.freeze_authority || "")}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#a1a7bb]">Token Program</div>
                      <div className="font-bold mt-0.5 text-white">
                        {sf?.checked ? sf.token_program : "—"}
                      </div>
                    </div>
                  </div>

                  {sf?.risky_extensions?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {sf.risky_extensions.map((e) => (
                        <span key={e} className="rounded-md bg-[#ea3943]/20 text-[#ff8a92] px-2 py-0.5 text-[10px] font-bold">
                          {e}
                        </span>
                      ))}
                    </div>
                  )}

                  {sf?.risk_reasons?.length > 0 && (
                    <ul className="space-y-1 text-[11px] text-[#e6edf7] pt-1 border-t border-white/10">
                      {sf.risk_reasons.map((r, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className={tone.text}>•</span>
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="text-[10px] text-[#808a9d] pt-1">
                    Verified directly against Solana Mainnet JSON-RPC `getMultipleAccounts` —
                    never inferred from market data.
                  </div>
                </div>
              );
            })()}

            {/* Live Buy vs Sell Pressure Bar + Timestamped Recent Tape */}
            <div className="rounded-2xl border border-[#222531] bg-[#171924] p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5 text-white">
                  <Activity className="w-4 h-4 text-[#3861fb]" /> Live On-Chain Buy vs Sell Flow
                </span>
                <span className="font-num text-[#a1a7bb]">
                  Buy {fmtUSD(intel.signal.buy_volume_usd)} / Sell{" "}
                  {fmtUSD(intel.signal.sell_volume_usd)}
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#ea3943]/70 overflow-hidden">
                <div
                  className="h-full bg-[#16c784]"
                  style={{ width: `${Math.min(100, Math.max(0, intel.signal.buy_pressure_pct))}%` }}
                />
              </div>

              {(intel.recent_trades?.length || 0) > 0 && (
                <div className="pt-2 border-t border-[#222531] max-h-48 overflow-y-auto">
                  <table className="w-full text-left text-[11px] font-num">
                    <thead className="text-[10px] uppercase text-[#808a9d]">
                      <tr>
                        <th className="py-1.5">Time</th>
                        <th className="py-1.5">Side</th>
                        <th className="py-1.5 text-right">Amount</th>
                        <th className="py-1.5 text-right">DEX / Tx</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222531]/60">
                      {intel.recent_trades.slice(0, 10).map((t, i) => (
                        <tr key={`${t.tx_hash}-${i}`}>
                          <td className="py-1.5 text-[#a1a7bb]">{fmtRelTime(t.timestamp)}</td>
                          <td className="py-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold uppercase text-[10px] ${
                                t.kind === "buy"
                                  ? "bg-[#16c784]/15 text-[#16c784]"
                                  : "bg-[#ea3943]/15 text-[#ea3943]"
                              }`}
                            >
                              {t.kind}
                            </span>
                          </td>
                          <td className="py-1.5 text-right font-semibold text-white">
                            {fmtUSD(t.volume_usd)}
                          </td>
                          <td className="py-1.5 text-right text-[#6188ff]">
                            <a
                              href={`https://solscan.io/tx/${t.tx_hash}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 hover:underline"
                            >
                              {t.pool_dex} <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Top Whale Holders */}
            <div className="rounded-2xl border border-[#222531] bg-[#171924] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#222531] flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
                  <Users className="w-4 h-4 text-amber-400" /> Top Whale Holders
                </span>
                <span className="text-xs text-[#808a9d]">
                  {intel.top_holders?.length || 0} tracked
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-num">
                  <thead className="border-b border-[#222531] text-[10px] uppercase text-[#808a9d]">
                    <tr>
                      <th className="py-2.5 pl-4 pr-2">#</th>
                      <th className="py-2.5 px-2">Whale Wallet</th>
                      <th className="py-2.5 px-2 text-right">Supply %</th>
                      <th className="py-2.5 pl-2 pr-4 text-right">Est. Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222531]">
                    {(intel.top_holders || []).slice(0, 8).map((h) => (
                      <tr key={h.address} className="hover:bg-[#1e2130]">
                        <td className="py-2.5 pl-4 pr-2 text-[#808a9d]">{h.rank}</td>
                        <td className="py-2.5 px-2 font-mono-num text-[#6188ff]">
                          <a
                            href={`https://solscan.io/account/${h.address}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 hover:underline"
                          >
                            {shortAddr(h.address)}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </td>
                        <td className="py-2.5 px-2 text-right font-semibold text-white">
                          {h.percentage.toFixed(2)}%
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-right text-[#cfd6e4]">
                          {fmtUSD(h.value_usd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Smart Money Top Profitable Traders */}
            <div className="rounded-2xl border border-[#222531] bg-[#171924] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#222531] flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
                  <ShieldAlert className="w-4 h-4 text-[#16c784]" /> Top Smart-Money Traders (Realized PnL)
                </span>
                <span className="text-xs text-[#808a9d]">
                  {intel.top_traders?.length || 0} wallets
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-num">
                  <thead className="border-b border-[#222531] text-[10px] uppercase text-[#808a9d]">
                    <tr>
                      <th className="py-2.5 pl-4 pr-2">Trader Wallet</th>
                      <th className="py-2.5 px-2 text-right">Realized PnL</th>
                      <th className="py-2.5 px-2 text-right">Buys / Sells</th>
                      <th className="py-2.5 pl-2 pr-4 text-right">Avg Buy → Sell</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#222531]">
                    {(intel.top_traders || []).slice(0, 6).map((tr) => (
                      <tr key={tr.address} className="hover:bg-[#1e2130]">
                        <td className="py-2.5 pl-4 pr-2 font-mono-num text-[#6188ff]">
                          <a
                            href={`https://solscan.io/account/${tr.address}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 hover:underline"
                          >
                            {shortAddr(tr.address)}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </td>
                        <td
                          className={`py-2.5 px-2 text-right font-bold ${
                            tr.realized_pnl_usd >= 0 ? "text-[#16c784]" : "text-[#ea3943]"
                          }`}
                        >
                          {tr.realized_pnl_usd >= 0 ? "+" : ""}
                          {fmtUSD(tr.realized_pnl_usd)}
                        </td>
                        <td className="py-2.5 px-2 text-right text-[#cfd6e4]">
                          {tr.buy_count.toLocaleString()} / {tr.sell_count.toLocaleString()}
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-right text-[#a1a7bb]">
                          ${tr.avg_buy_usd.toPrecision(4)} → ${tr.avg_sell_usd.toPrecision(4)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
