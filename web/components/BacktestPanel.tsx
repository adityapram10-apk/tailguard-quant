"use client";

import { useEffect, useState } from "react";
import { BacktestComparison, runBacktest } from "@/lib/api";
import { EquityChart } from "./EquityChart";

function fmtTradeTime(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function BacktestPanel({
  onResult,
}: {
  onResult?: (res: BacktestComparison) => void;
}) {
  const [strategy, setStrategy] = useState("momentum_breakout");
  const [cohort, setCohort] = useState("all");
  const [tradeSize, setTradeSize] = useState(2500);
  const [entryPct, setEntryPct] = useState(1.5);
  const [holdHours, setHoldHours] = useState(12);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestComparison | null>(null);

  const execute = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await runBacktest({
        strategy,
        cohort,
        trade_size_usd: tradeSize,
        entry_return_pct: entryPct,
        hold_hours: holdHours,
      });
      setResult(data);
      onResult?.(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to run backtest");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void execute();
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategy, cohort, tradeSize, entryPct, holdHours]);

  return (
    <div className="space-y-5">
      {/* Live Auto-Reactive Control Bar */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 rounded-2xl border border-[#222531] bg-[#171924] p-4">
        <div>
          <label className="block text-[11px] font-semibold text-[#808a9d] mb-1">Strategy</label>
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value)}
            className="w-full rounded-lg bg-[#222531] px-3 py-2 text-xs font-medium text-white outline-none focus:ring-1 focus:ring-[#3861fb]"
          >
            <option value="momentum_breakout">Momentum Breakout</option>
            <option value="dip_mean_reversion">Dip Mean-Reversion</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#808a9d] mb-1">Universe</label>
          <select
            value={cohort}
            onChange={(e) => setCohort(e.target.value)}
            className="w-full rounded-lg bg-[#222531] px-3 py-2 text-xs font-medium text-white outline-none focus:ring-1 focus:ring-[#3861fb]"
          >
            <option value="all">Full Solana (Active + Dead)</option>
            <option value="long_tail">Distressed Long-Tail</option>
            <option value="major">Major Survivors</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#808a9d] mb-1">Order Size ($)</label>
          <input
            type="number"
            min={100}
            max={100000}
            step={250}
            value={tradeSize}
            onChange={(e) => setTradeSize(Number(e.target.value) || 1000)}
            className="w-full rounded-lg bg-[#222531] px-3 py-2 text-xs font-num font-semibold text-white outline-none focus:ring-1 focus:ring-[#3861fb]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#808a9d] mb-1">Trigger (%)</label>
          <input
            type="number"
            min={0.5}
            max={30}
            step={0.5}
            value={entryPct}
            onChange={(e) => setEntryPct(Number(e.target.value) || 3)}
            className="w-full rounded-lg bg-[#222531] px-3 py-2 text-xs font-num font-semibold text-white outline-none focus:ring-1 focus:ring-[#3861fb]"
          />
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#808a9d] mb-1">
            Hold (Hours) {loading && <span className="text-[#6188ff] ml-1">· live</span>}
          </label>
          <input
            type="number"
            min={1}
            max={72}
            value={holdHours}
            onChange={(e) => setHoldHours(Number(e.target.value) || 12)}
            className="w-full rounded-lg bg-[#222531] px-3 py-2 text-xs font-num font-semibold text-white outline-none focus:ring-1 focus:ring-[#3861fb]"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#ea3943]/40 bg-[#ea3943]/10 px-4 py-3 text-xs text-[#ff8b92]">
          {error}
        </div>
      )}

      {result && (
        <>
          {/* Clean Stat Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatTile
              label="Naive Return (Survivors Only)"
              value={`${result.naive.total_return_pct >= 0 ? "+" : ""}${result.naive.total_return_pct.toFixed(2)}%`}
              sub={`${result.naive.trades_count} trades · Win ${result.naive.win_rate_pct.toFixed(0)}%`}
              tone={result.naive.total_return_pct >= 0 ? "green" : "red"}
            />
            <StatTile
              label="True Return (Survivorship-Free)"
              value={`${result.true_survivorship_free.total_return_pct >= 0 ? "+" : ""}${result.true_survivorship_free.total_return_pct.toFixed(2)}%`}
              sub={`${result.true_survivorship_free.trades_count} trades · MaxDD -${result.true_survivorship_free.max_drawdown_pct.toFixed(1)}%`}
              tone={result.true_survivorship_free.total_return_pct >= 0 ? "green" : "red"}
            />
            <StatTile
              label="Survivorship Bias Inflation"
              value={`${result.bias_inflation_pct >= 0 ? "+" : ""}${result.bias_inflation_pct.toFixed(2)}%`}
              sub="Hidden phantom alpha exposed"
              tone="blue"
            />
            <StatTile
              label="Rug / Illiquid Casualties"
              value={`${result.rug_casualties} Trades`}
              sub={`Across ${result.true_survivorship_free.pools_evaluated} Solana pools`}
              tone="red"
            />
          </div>

          {/* Chart Card */}
          <div className="rounded-2xl border border-[#222531] bg-[#171924] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                Indexed Equity Curve (Base 100) — Naive vs. True Survivorship-Free
              </h3>
              <span className="text-xs text-[#808a9d] font-num">
                Sharpe: {result.naive.sharpe_ratio.toFixed(2)} (Naive) vs{" "}
                {result.true_survivorship_free.sharpe_ratio.toFixed(2)} (True)
              </span>
            </div>
            <EquityChart
              naive={result.naive.equity_curve}
              trueCurve={result.true_survivorship_free.equity_curve}
            />
          </div>

          {/* Forensic Trade Table */}
          <div className="rounded-2xl border border-[#222531] bg-[#171924] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#222531] flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                Forensic Trade Ledger (Rug Casualties &amp; Worst Drawdowns)
              </h3>
              <span className="text-xs text-[#808a9d]">{result.forensic_trades.length} shown</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-num">
                <thead className="border-b border-[#222531] text-[11px] uppercase text-[#808a9d]">
                  <tr>
                    <th className="py-3 pl-5 pr-3">Token</th>
                    <th className="py-3 px-3">Buy → Sell Window</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3">Naive Visibility</th>
                    <th className="py-3 px-3 text-right">Entry → Exit</th>
                    <th className="py-3 px-3 text-right">AMM Slippage</th>
                    <th className="py-3 pl-3 pr-5 text-right">Net Return</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222531]">
                  {result.forensic_trades.slice(0, 15).map((tr, idx) => (
                    <tr key={`${tr.pool_address}-${idx}`} className="hover:bg-[#1e2130]">
                      <td className="py-3 pl-5 pr-3 font-bold text-white">{tr.symbol}</td>
                      <td className="py-3 px-3 text-[11px] text-[#a1a7bb]">
                        {fmtTradeTime(tr.entry_time)} → {fmtTradeTime(tr.exit_time)}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            tr.pool_status === "active"
                              ? "bg-[#16c784]/15 text-[#16c784]"
                              : "bg-[#ea3943]/15 text-[#ea3943]"
                          }`}
                        >
                          {tr.pool_status}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        {tr.included_in_naive ? (
                          <span className="text-[#a1a7bb]">Included</span>
                        ) : (
                          <span className="text-amber-300 font-semibold">Omitted (Bias)</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right text-[#cfd6e4]">
                        ${tr.entry_price_usd.toPrecision(4)} → ${tr.exit_price_usd.toPrecision(4)}
                      </td>
                      <td className="py-3 px-3 text-right text-amber-300">
                        {tr.slippage_bps.toFixed(0)} bps
                      </td>
                      <td
                        className={`py-3 pl-3 pr-5 text-right font-bold ${
                          tr.net_return_pct >= 0 ? "text-[#16c784]" : "text-[#ea3943]"
                        }`}
                      >
                        {tr.net_return_pct >= 0 ? "+" : ""}
                        {tr.net_return_pct.toFixed(2)}%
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
  );
}

function StatTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone: "green" | "red" | "blue";
}) {
  const color =
    tone === "green"
      ? "text-[#16c784]"
      : tone === "red"
      ? "text-[#ea3943]"
      : "text-[#6188ff]";
  return (
    <div className="rounded-2xl border border-[#222531] bg-[#171924] p-4">
      <div className="text-xs font-medium text-[#808a9d]">{label}</div>
      <div className={`text-2xl font-bold font-num mt-1 ${color}`}>{value}</div>
      <div className="text-[11px] text-[#808a9d] mt-1">{sub}</div>
    </div>
  );
}
