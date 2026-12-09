"use client";

import { useState } from "react";
import { Database, Lock, Radio, RefreshCw, Search, Server } from "lucide-react";
import {
  fetchWalletRisk,
  TelemetryData,
  triggerLiveSync,
} from "@/lib/api";

export function TelemetryPanel({
  data,
  onSynced,
}: {
  data: TelemetryData | null;
  onSynced: () => Promise<void>;
}) {
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [walletInput, setWalletInput] = useState("");
  const [walletResult, setWalletResult] = useState<Record<string, unknown> | null>(null);
  const [walletErr, setWalletErr] = useState<string | null>(null);

  const handleSync = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await triggerLiveSync();
      setSyncMsg(
        `Refreshed live spot state for ${res.live_pools_refreshed} Solana pools from CoinGecko Analyst API, ` +
          `re-verified ${res.mints_verified_on_chain} SPL mints against Solana mainnet RPC ` +
          `(${res.high_risk_mints} flagged HIGH RISK). Frozen cohort: ${res.cohort_pools} pools / ` +
          `${res.cohort_candles.toLocaleString()} OHLCV rows.`
      );
      await onSynced();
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
        <div className="rounded-2xl border border-[#222531] bg-[#171924] p-5">
          <div className="flex items-center justify-between text-xs text-[#808a9d]">
            <span className="inline-flex items-center gap-1.5">
              <Database className="w-4 h-4 text-[#16c784]" /> Analytical Store
            </span>
            <span className="uppercase font-semibold text-[#16c784]">
              {data?.store.backend || "ready"}
            </span>
          </div>
          <div className="text-2xl font-bold font-num text-white mt-2">
            {data?.store.pools_count ?? 0} Pools
          </div>
          <div className="text-xs text-[#808a9d] mt-1 font-num">
            {data?.store.candles_count.toLocaleString() ?? 0} hourly OHLCV rows in the frozen cohort
          </div>
        </div>

        <div className="rounded-2xl border border-[#222531] bg-[#171924] p-5">
          <div className="flex items-center justify-between text-xs text-[#808a9d]">
            <span className="inline-flex items-center gap-1.5">
              <Server className="w-4 h-4 text-[#3861fb]" /> Valkey Cache Shield
            </span>
            <span className="uppercase font-semibold text-[#6188ff]">
              {data?.cache.backend || "ready"}
            </span>
          </div>
          <div className="text-2xl font-bold font-num text-white mt-2">
            {((data?.cache.hit_ratio ?? 0) * 100).toFixed(1)}% Hit Ratio
          </div>
          <div className="text-xs text-[#808a9d] mt-1 font-num">
            {data?.cache.hits ?? 0} hits · {data?.cache.misses ?? 0} misses
          </div>
        </div>

        <div className="rounded-2xl border border-[#222531] bg-[#171924] p-5">
          <div className="text-xs text-[#808a9d]">CoinGecko Analyst Quota</div>
          <div className="text-2xl font-bold font-num text-[#16c784] mt-2">
            {data?.quota
              ? data.quota.current_remaining_monthly_calls.toLocaleString()
              : data?.config.mode || "LIVE"}
          </div>
          <div className="text-xs text-[#808a9d] mt-1 font-num">
            {data?.quota
              ? `of ${data.quota.monthly_call_credit.toLocaleString()} calls (${data.quota.rate_limit_request_per_minute} rpm)`
              : "Protected by server-side rate limiter"}
          </div>
        </div>
      </div>

      {/* Data integrity: what is live, what is deliberately frozen, what RPC said */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#16c784]/30 bg-[#16c784]/[0.06] p-5">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Radio className="w-4 h-4 text-[#16c784] animate-pulse" /> Live Spot Layer
            </span>
            <span className="font-num text-[#16c784]">
              {data?.live?.pools_live ?? 0} pools
            </span>
          </div>
          <div className="text-xs text-[#cfd6e4] mt-2 font-num">
            Refreshed{" "}
            {data?.live?.spot_refreshed_at
              ? new Date(data.live.spot_refreshed_at).toLocaleTimeString()
              : "—"}{" "}
            · 45s TTL
          </div>
          <div className="text-[11px] text-[#808a9d] mt-2">
            Price, reserve depth and 24h volume come from{" "}
            <span className="text-[#cfd6e4]">/onchain/networks/solana/pools/multi</span> on every request.
          </div>
          <div className="text-[11px] text-[#808a9d] mt-2 border-t border-white/5 pt-2">
            The 168h OHLCV cohort is <span className="text-amber-300 font-semibold">frozen by design</span>{" "}
            (snapshot {data?.live?.cohort_snapshot_at ? new Date(data.live.cohort_snapshot_at).toLocaleDateString() : "—"}):
            a point-in-time cohort is what makes the backtest survivorship-free. Re-pulling it would silently
            delete the rugged pools and reintroduce the bias.
          </div>
        </div>

        <div className="rounded-2xl border border-[#222531] bg-[#171924] p-5">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-white">
              <Lock className="w-4 h-4 text-[#3861fb]" /> Solana Mainnet Mint Forensics
            </span>
            <span className="font-num text-[#808a9d]">{data?.on_chain?.rpc || "—"}</span>
          </div>
          <div className="grid grid-cols-4 gap-2 mt-3 text-center font-num">
            <div>
              <div className="text-lg font-bold text-[#16c784]">{data?.on_chain?.safe ?? 0}</div>
              <div className="text-[10px] text-[#808a9d]">Safe</div>
            </div>
            <div>
              <div className="text-lg font-bold text-amber-300">{data?.on_chain?.caution ?? 0}</div>
              <div className="text-[10px] text-[#808a9d]">Caution</div>
            </div>
            <div>
              <div className="text-lg font-bold text-[#ff6b75]">{data?.on_chain?.high_risk ?? 0}</div>
              <div className="text-[10px] text-[#808a9d]">High Risk</div>
            </div>
            <div>
              <div className="text-lg font-bold text-[#9aa4bb]">{data?.on_chain?.mints_unverified ?? 0}</div>
              <div className="text-[10px] text-[#808a9d]">Unverified</div>
            </div>
          </div>
          <div className="text-[11px] text-[#808a9d] mt-3 border-t border-white/5 pt-2">
            {data?.on_chain?.token_2022 ?? 0} mints run on Token-2022. A mint is only ever shown as safe when
            mainnet RPC confirmed mint &amp; freeze authority are revoked and no issuer-control extension
            (permanent delegate, transfer hook, pausable) is present.
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-[#222531] bg-[#171924] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-white">Force Live Refresh &amp; Re-verify On-Chain</h4>
          <p className="text-xs text-[#808a9d] mt-0.5">
            Bypasses the TTL cache: re-pulls live Solana spot state from CoinGecko and re-runs mainnet RPC
            mint forensics on every tracked token.
          </p>
        </div>
        <button
          onClick={handleSync}
          disabled={syncing}
          className="inline-flex items-center gap-2 rounded-lg bg-[#3861fb] hover:bg-[#4c72ff] text-white font-semibold px-4 py-2 text-xs cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Refreshing..." : "Force Live Refresh"}
        </button>
      </div>

      {syncMsg && (
        <div className="rounded-xl border border-[#16c784]/40 bg-[#16c784]/10 px-4 py-2.5 text-xs text-[#8cf0c8]">
          {syncMsg}
        </div>
      )}

      <div className="rounded-2xl border border-[#222531] bg-[#171924] p-5 space-y-3">
        <h4 className="text-sm font-bold text-white">
          Solana Wallet PnL &amp; Risk Lookup (/onchain/wallets/&#123;address&#125;/pnl)
        </h4>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Paste any Solana wallet address (base58)..."
            value={walletInput}
            onChange={(e) => setWalletInput(e.target.value)}
            className="flex-1 rounded-lg bg-[#222531] px-3 py-2 text-xs font-mono-num text-white outline-none focus:ring-1 focus:ring-[#3861fb]"
          />
          <button
            onClick={handleWalletAudit}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3861fb] hover:bg-[#4c72ff] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" /> Inspect
          </button>
        </div>
        {walletErr && <div className="text-xs text-[#ea3943]">{walletErr}</div>}
        {walletResult && (
          <pre className="rounded-xl bg-[#0d1421] border border-[#222531] p-3 text-[11px] font-mono-num text-[#cfd6e4] overflow-x-auto max-h-60">
            {JSON.stringify(walletResult, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}
