"use client";

import { useEffect, useState } from "react";
import { Database, RefreshCw, Search, Server } from "lucide-react";
import {
  fetchTelemetry,
  fetchWalletRisk,
  TelemetryData,
  triggerLiveSync,
} from "@/lib/api";
import { CoinGeckoBadge } from "./CoinGeckoBadge";

export function TelemetryPanel() {
  const [data, setData] = useState<TelemetryData | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [walletInput, setWalletInput] = useState("");
  const [walletResult, setWalletResult] = useState<Record<string, unknown> | null>(null);
  const [walletErr, setWalletErr] = useState<string | null>(null);

  const load = async () => {
    try {
      const t = await fetchTelemetry();
      setData(t);
    } catch {
      /* ignore transient */
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSync = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await triggerLiveSync();
      setSyncMsg(
        `Synced ${res.synced_pools} live Solana pools and ${res.synced_candles} OHLCV candles from CoinGecko Analyst API.`
      );
      await load();
    } catch (e) {
      setSyncMsg(e instanceof Error ? e.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleWalletAudit = async () => {
    setWalletErr(null);
    setWalletResult(null);
    try {
      const res = await fetchWalletRisk(walletInput.trim());
      setWalletResult(res);
    } catch (e) {
      setWalletErr(e instanceof Error ? e.message : "Wallet lookup failed");
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Database className="w-4 h-4 text-emerald-400" /> ClickHouse Analytical Store
            </span>
            <span className="font-mono-num uppercase text-emerald-300">
              {data?.store.backend || "loading"}
            </span>
          </div>
          <div className="text-2xl font-bold font-mono-num text-slate-100">
            {data?.store.pools_count ?? 0}{" "}
            <span className="text-xs font-normal text-slate-400">
              pools ({data?.store.active_pools ?? 0} active / {data?.store.dead_pools ?? 0} distressed)
            </span>
          </div>
          <div className="text-xs text-slate-400 font-mono-num">
            {data?.store.candles_count.toLocaleString() ?? 0} hourly OHLCV rows stored
          </div>
        </div>

        <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Server className="w-4 h-4 text-sky-400" /> Valkey Rate-Limit Shield
            </span>
            <span className="font-mono-num uppercase text-sky-300">
              {data?.cache.backend || "loading"}
            </span>
          </div>
          <div className="text-2xl font-bold font-mono-num text-slate-100">
            {((data?.cache.hit_ratio ?? 0) * 100).toFixed(1)}%{" "}
            <span className="text-xs font-normal text-slate-400">cache hit ratio</span>
          </div>
          <div className="text-xs text-slate-400 font-mono-num">
            {data?.cache.hits ?? 0} hits / {data?.cache.misses ?? 0} misses
          </div>
        </div>

        <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>CoinGecko Analyst Quota</span>
            <CoinGeckoBadge compact />
          </div>
          <div className="text-2xl font-bold font-mono-num text-emerald-300">
            {data?.quota
              ? data.quota.current_remaining_monthly_calls.toLocaleString()
              : data?.config.mode || "SEEDED"}
          </div>
          <div className="text-xs text-slate-400 font-mono-num">
            {data?.quota
              ? `of ${data.quota.monthly_call_credit.toLocaleString()} calls (${data.quota.rate_limit_request_per_minute} req/min)`
              : "Seeded snapshot ready out-of-the-box"}
          </div>
        </div>
      </div>

      {/* Sync Action */}
      <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-200">
            Live CoinGecko Analyst Cohort Refresh
          </h4>
          <p className="text-xs text-slate-400 mt-0.5">
            Pulls fresh active &amp; distressed Solana pools via /onchain/pools/megafilter, 168h OHLCV, and cross-venue tickers into ClickHouse.
          </p>
        </div>
        <button
          onClick={handleSync}
          disabled={syncing}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-4 py-2 text-xs cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Syncing Live Cohort..." : "Sync Live Cohort Now"}
        </button>
      </div>

      {syncMsg && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {syncMsg}
        </div>
      )}

      {/* Solana Wallet PnL Risk Lookup */}
      <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4 space-y-3">
        <h4 className="text-sm font-semibold text-slate-200">
          Solana Wallet PnL &amp; Long-Tail Exposure Audit (CoinGecko /onchain/wallets/&#123;address&#125;/pnl)
        </h4>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Paste any Solana wallet address (base58)..."
            value={walletInput}
            onChange={(e) => setWalletInput(e.target.value)}
            className="flex-1 rounded-lg bg-[#090d14] border border-[#26354d] px-3 py-2 text-xs font-mono-num text-slate-100"
          />
          <button
            onClick={handleWalletAudit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#182436] hover:bg-[#22334c] border border-[#2c3f5c] px-4 py-2 text-xs font-medium text-slate-100 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" /> Inspect Wallet
          </button>
        </div>
        {walletErr && <div className="text-xs text-rose-300">{walletErr}</div>}
        {walletResult && (
          <pre className="rounded-lg bg-[#090d14] border border-[#1f2b3d] p-3 text-[11px] font-mono-num text-slate-300 overflow-x-auto max-h-60">
            {JSON.stringify(walletResult, null, 2)}
          </pre>
        )}
      </div>

      {/* Endpoints List */}
      <div className="rounded-xl border border-[#1f2b3d] bg-[#0f151f] p-4 space-y-2">
        <h4 className="text-xs uppercase tracking-wider text-slate-400 font-semibold">
          CoinGecko Analyst Endpoints Powering TailGuard Quant
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 font-mono-num text-xs">
          {(data?.endpoints_used || []).map((ep) => (
            <div
              key={ep}
              className="rounded bg-[#090d14] border border-[#1d2a3d] px-3 py-2 text-emerald-300"
            >
              {ep}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
