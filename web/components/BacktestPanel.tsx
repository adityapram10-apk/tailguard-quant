"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Play, ShieldAlert } from "lucide-react";
import { BacktestComparison, runBacktest } from "@/lib/api";
import { EquityChart } from "./EquityChart";
import { CoinGeckoBadge } from "./CoinGeckoBadge";

export function BacktestPanel() {
  const [strategy, setStrategy] = useState("momentum_breakout");
  const [cohort, setCohort] = useState("all");
  const [tradeSize, setTradeSize] = useState(2500);
  const [entryPct, setEntryPct] = useState(3.0);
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
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to run backtest");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void execute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-5">
      {/* Control Strip */}
      <div className="grid grid-cols-1 md:grid-cols-6 gap-3 rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4">
        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
            Strategy
          </label>
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value)}
            className="w-full rounded-lg bg-[#090d14] border border-[#26354d] px-3 py-2 text-sm text-slate-100"
          >
            <option value="momentum_breakout">Momentum Breakout</option>
            <option value="dip_mean_reversion">Dip Mean-Reversion</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
            Solana Cohort
          </label>
          <select
            value={cohort}
            onChange={(e) => setCohort(e.target.value)}
            className="w-full rounded-lg bg-[#090d14] border border-[#26354d] px-3 py-2 text-sm text-slate-100"
          >
            <option value="all">Full Solana Cohort (Active + Dead)</option>
            <option value="long_tail">Distressed Long-Tail Only</option>
            <option value="major">Major Liquid Pools Only</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
            Trade Size (USD)
          </label>
          <input
            type="number"
            min={100}
            max={100000}
            step={250}
            value={tradeSize}
            onChange={(e) => setTradeSize(Number(e.target.value) || 1000)}
            className="w-full rounded-lg bg-[#090d14] border border-[#26354d] px-3 py-2 text-sm font-mono-num text-slate-100"
          />
        </div>

        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
            Signal Threshold (%)
          </label>
          <input
            type="number"
            min={0.5}
            max={30}
            step={0.5}
            value={entryPct}
            onChange={(e) => setEntryPct(Number(e.target.value) || 3)}
            className="w-full rounded-lg bg-[#090d14] border border-[#26354d] px-3 py-2 text-sm font-mono-num text-slate-100"
          />
        </div>

        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
            Hold Window (Hrs)
          </label>
          <input
            type="number"
            min={1}
            max={72}
            value={holdHours}
            onChange={(e) => setHoldHours(Number(e.target.value) || 12)}
            className="w-full rounded-lg bg-[#090d14] border border-[#26354d] px-3 py-2 text-sm font-mono-num text-slate-100"
          />
        </div>

        <div className="flex items-end">
          <button
            onClick={execute}
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-4 py-2 text-sm transition disabled:opacity-50 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            {loading ? "Simulating..." : "Run Dual Backtest"}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {result && (
        <>
          {/* Hero Bias Callout */}
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs uppercase tracking-wider text-amber-300 font-semibold">
                  Survivorship-Bias Forensic Audit
                </div>
                <p className="text-sm text-slate-100 mt-0.5">
                  Naive backtesting overstated strategy returns by{" "}
                  <span className="font-mono-num font-bold text-amber-300">
                    {result.bias_inflation_pct >= 0 ? "+" : ""}
                    {result.bias_inflation_pct.toFixed(2)}%
                  </span>{" "}
                  and missed{" "}
                  <span className="font-mono-num font-bold text-rose-300">
                    {result.rug_casualties} illiquid / collapsed long-tail trade(s)
                  </span>{" "}
                  discovered via CoinGecko Analyst OHLCV + Megafilter cohorts.
                </p>
              </div>
            </div>
            <CoinGeckoBadge compact />
          </div>

          {/* Side-by-Side KPI Comparison */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <MetricCard
              title="Pass 1 — Naive (Survivors Only)"
              accent="emerald"
              m={result.naive}
              subtitle="Ignores pools that collapsed below $50k reserve; assumes flat 60 bps roundtrip."
            />
            <MetricCard
              title="Pass 2 — TailGuard True (Survivorship-Free)"
              accent="rose"
              m={result.true_survivorship_free}
              subtitle="Includes point-in-time dead/distressed Solana pools + dynamic AMM reserve slippage."
            />
          </div>

          {/* Dual Equity Curve */}
          <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-200">
                Indexed Equity Curve (Start = 100.0)
              </h3>
              <span className="text-xs text-slate-400 font-mono-num">
                Evaluated {result.true_survivorship_free.pools_evaluated} real Solana pools
              </span>
            </div>
            <EquityChart
              naive={result.naive.equity_curve}
              trueCurve={result.true_survivorship_free.equity_curve}
            />
          </div>

          {/* Forensic Trade Table */}
          <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1f2b3d] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-semibold text-slate-200">
                  Forensic Trade Log (Worst Drawdowns &amp; Rug Casualties First)
                </h3>
              </div>
              <span className="text-xs text-slate-400">
                Showing {result.forensic_trades.length} trades
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0a0f17] text-slate-400 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-2.5">Token</th>
                    <th className="px-4 py-2.5">Pool Status</th>
                    <th className="px-4 py-2.5">In Naive?</th>
                    <th className="px-4 py-2.5 text-right">Entry ($)</th>
                    <th className="px-4 py-2.5 text-right">Exit ($)</th>
                    <th className="px-4 py-2.5 text-right">AMM Slippage</th>
                    <th className="px-4 py-2.5 text-right">True Net Return</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1a2434] font-mono-num">
                  {result.forensic_trades.slice(0, 15).map((tr, idx) => (
                    <tr key={`${tr.pool_address}-${idx}`} className="hover:bg-[#141d2b]">
                      <td className="px-4 py-2.5 font-sans font-semibold text-slate-100">
                        {tr.symbol}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-sans ${
                            tr.pool_status === "active"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/15 text-rose-300"
                          }`}
                        >
                          {tr.pool_status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-sans">
                        {tr.included_in_naive ? (
                          <span className="text-emerald-300">Yes</span>
                        ) : (
                          <span className="text-amber-300 font-medium">Hidden in Naive</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-300">
                        {tr.entry_price_usd.toPrecision(5)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-300">
                        {tr.exit_price_usd.toPrecision(5)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-amber-300">
                        {tr.slippage_bps.toFixed(0)} bps
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-semibold ${
                          tr.net_return_pct >= 0 ? "text-emerald-400" : "text-rose-400"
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

function MetricCard({
  title,
  subtitle,
  accent,
  m,
}: {
  title: string;
  subtitle: string;
  accent: "emerald" | "rose";
  m: BacktestComparison["naive"];
}) {
  const border =
    accent === "emerald" ? "border-emerald-500/30" : "border-rose-500/30";
  const badge =
    accent === "emerald" ? "text-emerald-300" : "text-rose-300";

  return (
    <div className={`rounded-xl border ${border} bg-[#0f151f] p-4 space-y-3`}>
      <div>
        <h4 className={`text-sm font-semibold ${badge}`}>{title}</h4>
        <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>
      </div>
      <div className="grid grid-cols-4 gap-2 pt-1 font-mono-num">
        <div>
          <div className="text-[11px] text-slate-400 font-sans">Total Return</div>
          <div
            className={`text-lg font-bold ${
              m.total_return_pct >= 0 ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {m.total_return_pct >= 0 ? "+" : ""}
            {m.total_return_pct.toFixed(2)}%
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400 font-sans">Max Drawdown</div>
          <div className="text-lg font-bold text-amber-300">
            -{m.max_drawdown_pct.toFixed(2)}%
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400 font-sans">Win Rate</div>
          <div className="text-lg font-bold text-slate-100">
            {m.win_rate_pct.toFixed(1)}%
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-400 font-sans">Sharpe / Trades</div>
          <div className="text-lg font-bold text-slate-100">
            {m.sharpe_ratio.toFixed(2)}{" "}
            <span className="text-xs text-slate-400">({m.trades_count})</span>
          </div>
        </div>
      </div>
    </div>
  );
}
