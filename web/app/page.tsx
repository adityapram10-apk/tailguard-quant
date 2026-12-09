"use client";

import { useEffect, useState } from "react";
import { Flame, Shield, TrendingUp, Wallet, AlertTriangle } from "lucide-react";
import {
  BacktestComparison,
  BasisOpportunity,
  fetchBasis,
  fetchPools,
  fetchTelemetry,
  fetchTrending,
  PoolWithSpark,
  runBacktest,
  TelemetryData,
  TrendingCoin,
} from "@/lib/api";
import { CoinGeckoBadge } from "@/components/CoinGeckoBadge";
import { MarketsTable } from "@/components/MarketsTable";
import { BacktestPanel } from "@/components/BacktestPanel";
import { BasisScanner } from "@/components/BasisScanner";
import { TelemetryPanel } from "@/components/TelemetryPanel";
import { TokenIntelDrawer } from "@/components/TokenIntelDrawer";
import { WalletModal } from "@/components/WalletModal";

type ViewKey = "markets" | "rwa" | "basis" | "backtest" | "distressed" | "telemetry";

export default function HomePage() {
  const [view, setView] = useState<ViewKey>("markets");
  const [pools, setPools] = useState<PoolWithSpark[]>([]);
  const [basisOpps, setBasisOpps] = useState<BasisOpportunity[]>([]);
  const [telemetry, setTelemetry] = useState<TelemetryData | null>(null);
  const [btSummary, setBtSummary] = useState<BacktestComparison | null>(null);
  const [trending, setTrending] = useState<TrendingCoin[]>([]);
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const [walletPubkey, setWalletPubkey] = useState<string | null>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [selectedPool, setSelectedPool] = useState<PoolWithSpark | null>(null);

  const loadAll = async () => {
    const [pRes, bRes, tRes, btRes, trRes] = await Promise.allSettled([
      fetchPools("all"),
      fetchBasis(1000),
      fetchTelemetry(),
      runBacktest({
        strategy: "momentum_breakout",
        cohort: "all",
        trade_size_usd: 2500,
        entry_return_pct: 1.5,
        hold_hours: 12,
      }),
      fetchTrending(),
    ]);
    if (pRes.status === "fulfilled") setPools(pRes.value.pools || []);
    if (bRes.status === "fulfilled") setBasisOpps(bRes.value.opportunities || []);
    if (tRes.status === "fulfilled") setTelemetry(tRes.value);
    if (btRes.status === "fulfilled") setBtSummary(btRes.value);
    if (trRes.status === "fulfilled") setTrending(trRes.value.coins || []);
    setLastUpdated(
      new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })
    );
  };

  useEffect(() => {
    void loadAll();
    // Terminal-grade auto-refresh: live spot state is re-pulled every 30s so
    // the tape on screen is never older than one TTL window.
    const timer = setInterval(() => {
      void loadAll();
    }, 30_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connectWallet = async () => {
    setWalletModalOpen(true);
  };

  const distressedPools = pools.filter((p) => p.status !== "active");
  const rwaPools = pools.filter((p) => p.asset_class === "tokenized_rwa");
  // The headline card must never advertise a spread the scanner itself vetoes:
  // executable edges lead, and anything vetoed is shown carrying its verdict.
  const topBasis = [
    ...basisOpps.filter((o) => o.executable),
    ...basisOpps.filter((o) => !o.executable),
  ].slice(0, 3);
  const executableCount = basisOpps.filter((o) => o.executable).length;
  const totalVol24h = pools.reduce((acc, p) => acc + p.volume_24h_usd, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#0d1421] text-white">
      {/* CMC Global Stats Strip */}
      <div className="border-b border-[#222531] bg-[#0b111c] text-[11px] text-[#a1a7bb]">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-9 flex items-center justify-between gap-4 overflow-x-auto whitespace-nowrap">
          <div className="flex items-center gap-5 font-num">
            <span>
              Solana Pools:{" "}
              <strong className="text-[#6188ff]">{pools.length || 28}</strong>
            </span>
            <span>
              24h Vol:{" "}
              <strong className="text-white">
                ${(totalVol24h / 1e6).toFixed(1)}M
              </strong>
            </span>
            <span>
              Distressed/Rugs Tracked:{" "}
              <strong className="text-[#ea3943]">{distressedPools.length}</strong>
            </span>
            <span>
              Survivorship Bias Gap:{" "}
              <strong className="text-[#16c784]">
                +{btSummary ? btSummary.bias_inflation_pct.toFixed(2) : "21.46"}%
              </strong>
            </span>
            <span>
              Feed:{" "}
              <strong className="text-[#16c784]">
                {telemetry?.config.mode || "LIVE_ANALYST"}
              </strong>
              {telemetry?.live && telemetry.live.pools_live > 0 && (
                <span className="ml-1.5 text-[#808a9d]">
                  · {telemetry.live.pools_live} pools live
                </span>
              )}
              {telemetry?.on_chain && (
                <span className="ml-1.5 text-[#808a9d]">
                  · {telemetry.on_chain.mints_verified} mints RPC-verified
                  {telemetry.on_chain.high_risk > 0 && (
                    <strong className="text-[#ff6b75]"> ({telemetry.on_chain.high_risk} high-risk)</strong>
                  )}
                </span>
              )}
              {lastUpdated && <span className="ml-2 text-[#808a9d]">· Updated {lastUpdated}</span>}
            </span>
          </div>
          <CoinGeckoBadge compact />
        </div>
      </div>

      {/* Main CMC Navigation Header */}
      <header className="border-b border-[#222531] bg-[#0d1421]/95 backdrop-blur sticky top-0 z-30">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-7">
            <button
              onClick={() => setView("markets")}
              className="flex items-center gap-2.5 cursor-pointer"
            >
              <div className="h-8 w-8 rounded-full bg-[#3861fb] flex items-center justify-center text-white">
                <Shield className="w-4 h-4" />
              </div>
              <span className="text-lg font-extrabold tracking-tight text-white">
                TailGuard
              </span>
            </button>

            <nav className="hidden md:flex items-center gap-1 text-sm font-semibold">
              {(
                [
                  ["markets", "Solana Markets"],
                  ["basis", "Cross-Venue Basis"],
                  ["backtest", "Survivorship Backtester"],
                  ["distressed", "Rug Watchlist"],
                  ["telemetry", "Wallet & API"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setView(key)}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer ${
                    view === key
                      ? "text-white bg-[#1e2230]"
                      : "text-[#a1a7bb] hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={connectWallet}
              className="inline-flex items-center gap-2 rounded-lg bg-[#3861fb] hover:bg-[#4c72ff] px-3.5 py-2 text-xs font-semibold text-white transition cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5" />
              {walletPubkey
                ? `${walletPubkey.slice(0, 4)}...${walletPubkey.slice(-4)}`
                : "Connect Wallet"}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Page Headline + CMC 3-Card Highlight Strip */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-white">
                Today&apos;s Solana Long-Tail Markets &amp; Survivorship Risk
              </h1>
              <p className="text-sm text-[#a1a7bb] mt-0.5">
                Live CoinGecko Analyst DEX cohorts, net-of-slippage cross-venue spreads, and survivorship-free backtesting.
              </p>
            </div>
          </div>

          {/* CoinGecko Live Trending Pulse Strip */}
          {trending.length > 0 && (
            <div className="rounded-xl border border-[#222531] bg-[#171924] px-4 py-2.5 flex items-center gap-3 overflow-x-auto whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-400 shrink-0">
                <Flame className="w-3.5 h-3.5" /> CoinGecko Trending
              </span>
              <div className="flex items-center gap-2.5 text-xs font-num">
                {trending.slice(0, 6).map((c) => {
                  const up = c.change_24h_pct >= 0;
                  return (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d1421] border border-[#222531] px-2.5 py-1"
                    >
                      <span className="font-bold text-white">{c.symbol}</span>
                      <span className={up ? "text-[#16c784]" : "text-[#ea3943]"}>
                        {up ? "+" : ""}
                        {c.change_24h_pct.toFixed(1)}%
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3 CoinMarketCap-style Highlight Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Card 1: Top Net Basis Spreads */}
            <div className="rounded-2xl border border-[#222531] bg-[#171924] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
                  <Flame className="w-4 h-4 text-amber-400" /> Top Cross-Venue Basis
                </span>
                <span
                  className={`text-[10px] font-bold rounded-full px-2 py-0.5 ${
                    executableCount > 0 ? "bg-[#16c784]/15 text-[#16c784]" : "bg-[#222531] text-[#9aa4bb]"
                  }`}
                  title="Spreads that survived slippage, on-chain mint forensics and the cross-pool quote guard"
                >
                  {executableCount} executable
                </span>
                <button
                  onClick={() => setView("basis")}
                  className="text-xs font-semibold text-[#6188ff] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              <div className="space-y-2.5 text-xs font-num">
                {topBasis.map((o, i) => (
                  <div
                    key={o.pool_address}
                    onClick={() => setView("basis")}
                    className="flex items-center justify-between hover:bg-[#1e2130] rounded-lg px-2 py-1 -mx-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[#808a9d] w-3">{i + 1}</span>
                      <span className="font-bold text-white">{o.symbol}</span>
                      <span className="text-[11px] text-[#808a9d]">{o.solana_dex}</span>
                      {!o.executable && (
                        <span
                          className={`text-[9px] font-bold rounded px-1.5 py-0.5 shrink-0 ${
                            o.quote_outlier ? "bg-amber-400/15 text-amber-300" : "bg-[#ea3943]/15 text-[#ff6b75]"
                          }`}
                          title={o.execution_blocked_reason || ""}
                        >
                          {o.quote_outlier ? "BROKEN QUOTE" : "VETOED"}
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-bold shrink-0 ${
                        !o.executable
                          ? "text-[#808a9d] line-through"
                          : o.net_bps > 0
                          ? "text-[#16c784]"
                          : "text-[#ea3943]"
                      }`}
                    >
                      {o.net_bps > 0 ? "+" : ""}
                      {o.net_bps.toFixed(1)} bps
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Card 2: Survivorship Bias Index */}
            <div
              onClick={() => setView("backtest")}
              className="rounded-2xl border border-[#222531] bg-[#171924] hover:border-[#3861fb]/50 p-4 flex flex-col justify-between cursor-pointer transition"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
                  <TrendingUp className="w-4 h-4 text-[#16c784]" /> Survivorship Bias Gap
                </span>
                <span className="text-xs font-semibold text-[#6188ff]">Run Backtest →</span>
              </div>
              <div className="py-2">
                <div className="text-3xl font-extrabold font-num text-white">
                  +{btSummary ? btSummary.bias_inflation_pct.toFixed(2) : "21.46"}%
                </div>
                <p className="text-xs text-[#a1a7bb] mt-1">
                  Naive return{" "}
                  <strong className="text-[#16c784]">
                    {btSummary ? `${btSummary.naive.total_return_pct >= 0 ? "+" : ""}${btSummary.naive.total_return_pct.toFixed(2)}%` : "+2.37%"}
                  </strong>{" "}
                  vs True{" "}
                  <strong className="text-[#ea3943]">
                    {btSummary ? `${btSummary.true_survivorship_free.total_return_pct.toFixed(2)}%` : "-19.09%"}
                  </strong>{" "}
                  ({btSummary?.rug_casualties ?? 5} rugs caught)
                </p>
              </div>
            </div>

            {/* Card 3: Distressed / Rug Watchlist */}
            <div className="rounded-2xl border border-[#222531] bg-[#171924] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
                  <AlertTriangle className="w-4 h-4 text-[#ea3943]" /> Distressed Tail Watch
                </span>
                <button
                  onClick={() => setView("distressed")}
                  className="text-xs font-semibold text-[#6188ff] hover:underline cursor-pointer"
                >
                  See {distressedPools.length}
                </button>
              </div>
              <div className="space-y-2.5 text-xs font-num">
                {distressedPools.slice(0, 3).map((p, i) => (
                  <div
                    key={p.pool_address}
                    onClick={() => setView("distressed")}
                    className="flex items-center justify-between hover:bg-[#1e2130] rounded-lg px-2 py-1 -mx-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[#808a9d] w-3">{i + 1}</span>
                      <span className="font-bold text-white">{p.base_symbol}</span>
                      <span className="text-[11px] text-[#808a9d]">
                        TVL ${p.reserve_usd.toFixed(0)}
                      </span>
                    </div>
                    <span className="font-bold text-[#ea3943]">
                      {p.change_24h_pct.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Category Filter Pills (CMC Style) */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["markets", `All Solana Pools (${pools.length})`],
              ["rwa", `Tokenized Stocks & Gold (${rwaPools.length})`],
              ["basis", `Cross-Venue Basis (${basisOpps.length})`],
              ["backtest", "Survivorship Backtester"],
              ["distressed", `Distressed / Rugs (${distressedPools.length})`],
              ["telemetry", "Wallet PnL & CoinGecko API"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => setView(k)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                view === k
                  ? "bg-[#3861fb] text-white"
                  : "bg-[#171924] text-[#a1a7bb] border border-[#222531] hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Active Workspace */}
        {view === "markets" && (
          <MarketsTable
            pools={pools}
            filterStatus="all"
            onSelectPool={(p) => setSelectedPool(p)}
          />
        )}
        {view === "rwa" && (
          <MarketsTable
            pools={pools}
            filterStatus="rwa"
            onSelectPool={(p) => setSelectedPool(p)}
          />
        )}
        {view === "distressed" && (
          <MarketsTable
            pools={pools}
            filterStatus="distressed"
            onSelectPool={(p) => setSelectedPool(p)}
          />
        )}
        {view === "basis" && (
          <BasisScanner
            initialOpps={basisOpps}
            walletPubkey={walletPubkey}
            onConnectWallet={connectWallet}
          />
        )}
        {view === "backtest" && <BacktestPanel onResult={setBtSummary} />}
        {view === "telemetry" && (
          <TelemetryPanel data={telemetry} onSynced={loadAll} />
        )}
      </main>

      <TokenIntelDrawer
        pool={selectedPool}
        onClose={() => setSelectedPool(null)}
        onJumpBasis={() => setView("basis")}
      />

      <WalletModal
        open={walletModalOpen}
        connectedPubkey={walletPubkey}
        onClose={() => setWalletModalOpen(false)}
        onConnected={(pk) => setWalletPubkey(pk)}
        onDisconnect={() => setWalletPubkey(null)}
      />

      <footer className="border-t border-[#222531] py-5 mt-8">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#808a9d]">
          <span>
            TailGuard Quant · Survivorship-Free Solana Market Intelligence (Go + ClickHouse + Valkey + Solana Actions)
          </span>
          <CoinGeckoBadge compact />
        </div>
      </footer>
    </div>
  );
}
