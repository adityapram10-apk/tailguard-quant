"use client";

import { useState } from "react";
import { Search, ShieldCheck, AlertOctagon, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { PoolWithSpark } from "@/lib/api";
import { Sparkline } from "./Sparkline";

const AVATAR_COLORS = [
  "#3861fb",
  "#16c784",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#ef4444",
];

function colorForSymbol(sym: string): string {
  let h = 0;
  for (let i = 0; i < sym.length; i++) h = (h * 31 + sym.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function fmtCompact(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

function fmtPrice(p: number): string {
  if (p >= 1000) return `$${p.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (p >= 1) return `$${p.toFixed(3)}`;
  if (p >= 0.01) return `$${p.toFixed(4)}`;
  return `$${p.toPrecision(4)}`;
}

export function MarketsTable({
  pools,
  filterStatus,
  onSelectPool,
}: {
  pools: PoolWithSpark[];
  filterStatus: "all" | "active" | "distressed" | "rwa";
  onSelectPool: (pool: PoolWithSpark) => void;
}) {
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"volume" | "reserve" | "change" | "gt">("volume");

  const filtered = pools
    .filter((p) => {
      if (filterStatus === "active" && p.status !== "active") return false;
      if (filterStatus === "distressed" && p.status === "active") return false;
      if (filterStatus === "rwa" && p.asset_class !== "tokenized_rwa") return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        p.base_symbol.toLowerCase().includes(q) ||
        p.dex_id.toLowerCase().includes(q) ||
        p.pool_name.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (sortBy === "reserve") return b.reserve_usd - a.reserve_usd;
      if (sortBy === "change") return b.change_24h_pct - a.change_24h_pct;
      if (sortBy === "gt") return b.gt_score - a.gt_score;
      return b.volume_24h_usd - a.volume_24h_usd;
    });

  return (
    <div className="rounded-2xl border border-[#222531] bg-[#171924] overflow-hidden">
      {/* CMC-style Table Toolbar */}
      <div className="px-5 py-3.5 border-b border-[#222531] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#808a9d] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search token, pool, or DEX..."
            className="w-full rounded-lg bg-[#222531] border border-transparent focus:border-[#3861fb] pl-9 pr-3 py-1.5 text-xs text-white placeholder-[#808a9d] outline-none"
          />
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-[#808a9d]">Sort:</span>
          {(
            [
              ["volume", "24h Volume"],
              ["reserve", "Liquidity"],
              ["change", "24h %"],
              ["gt", "GT Score"],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              onClick={() => setSortBy(k)}
              className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                sortBy === k
                  ? "bg-[#3861fb] text-white"
                  : "bg-[#222531] text-[#a1a7bb] hover:text-white"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* Dense CoinMarketCap Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#222531] text-[11px] font-semibold uppercase tracking-wide text-[#808a9d]">
              <th className="py-3 pl-5 pr-2 w-10">#</th>
              <th className="py-3 px-3">Name</th>
              <th className="py-3 px-3 text-right">Price</th>
              <th className="py-3 px-3 text-right">24h %</th>
              <th className="py-3 px-3 text-right">24h Volume</th>
              <th className="py-3 px-3 text-right">Pool Liquidity</th>
              <th className="py-3 px-3 text-center">GT Score</th>
              <th className="py-3 px-3 text-center">Cohort</th>
              <th className="py-3 pl-3 pr-5 text-right">Last 7 Days</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#222531] text-sm font-num">
            {filtered.map((p, idx) => {
              const up = p.change_24h_pct >= 0;
              const isDead = p.status !== "active";
              return (
                <tr
                  key={p.pool_address}
                  onClick={() => onSelectPool(p)}
                  className="hover:bg-[#1e2130] transition cursor-pointer"
                >
                  <td className="py-3.5 pl-5 pr-2 text-xs text-[#808a9d]">{idx + 1}</td>
                  <td className="py-3.5 px-3">
                    <div className="flex items-center gap-3">
                      <div
                        className="h-8 w-8 rounded-full flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                        style={{ backgroundColor: colorForSymbol(p.base_symbol) }}
                      >
                        {p.base_symbol.slice(0, 3).toUpperCase()}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">{p.base_symbol}</span>
                          {p.asset_class === "tokenized_rwa" && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/15 text-amber-300 font-bold uppercase">
                              RWA
                            </span>
                          )}
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-[#222531] text-[#a1a7bb] uppercase">
                            {p.dex_id}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#808a9d] truncate max-w-[180px]">
                          {p.pool_name}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-right font-semibold text-white">
                    {fmtPrice(p.price_usd)}
                  </td>
                  <td className="py-3.5 px-3 text-right font-semibold">
                    <span
                      className={`inline-flex items-center justify-end gap-0.5 ${
                        up ? "text-[#16c784]" : "text-[#ea3943]"
                      }`}
                    >
                      {up ? (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      )}
                      {Math.abs(p.change_24h_pct).toFixed(2)}%
                    </span>
                  </td>
                  <td className="py-3.5 px-3 text-right text-[#e2e8f0]">
                    {fmtCompact(p.volume_24h_usd)}
                  </td>
                  <td className="py-3.5 px-3 text-right text-[#e2e8f0]">
                    {fmtCompact(p.reserve_usd)}
                  </td>
                  <td className="py-3.5 px-3 text-center">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${
                        p.gt_score >= 75
                          ? "bg-[#16c784]/15 text-[#16c784]"
                          : p.gt_score >= 50
                          ? "bg-amber-400/15 text-amber-300"
                          : "bg-[#ea3943]/15 text-[#ea3943]"
                      }`}
                    >
                      {p.gt_score > 0 ? p.gt_score.toFixed(0) : "—"}
                    </span>
                  </td>
                  <td className="py-3.5 px-3 text-center">
                    {isDead ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#ea3943]/15 text-[#ea3943] px-2.5 py-0.5 text-[11px] font-semibold">
                        <AlertOctagon className="w-3 h-3" /> Distressed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#16c784]/15 text-[#16c784] px-2.5 py-0.5 text-[11px] font-semibold">
                        <ShieldCheck className="w-3 h-3" /> Survivor
                      </span>
                    )}
                  </td>
                  <td className="py-3.5 pl-3 pr-5">
                    <div className="flex justify-end">
                      <Sparkline points={p.sparkline} positive={up} />
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="py-10 text-center text-sm text-[#808a9d]">
                  No Solana pools match your filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
