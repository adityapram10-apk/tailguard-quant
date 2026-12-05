"use client";

import { useEffect, useState } from "react";
import { Activity, BarChart3, Shield, Wallet } from "lucide-react";
import { BacktestPanel } from "@/components/BacktestPanel";
import { BasisScanner } from "@/components/BasisScanner";
import { TelemetryPanel } from "@/components/TelemetryPanel";
import { CoinGeckoBadge } from "@/components/CoinGeckoBadge";
import { fetchTelemetry } from "@/lib/api";

type TabKey = "backtest" | "basis" | "telemetry";

export default function HomePage() {
  const [tab, setTab] = useState<TabKey>("backtest");
  const [mode, setMode] = useState<string>("LIVE_ANALYST");
  const [walletPubkey, setWalletPubkey] = useState<string | null>(null);

  useEffect(() => {
    fetchTelemetry()
      .then((t) => setMode(t.config.mode))
      .catch(() => setMode("OFFLINE"));
  }, []);

  const connectWallet = async () => {
    const provider = (
      window as unknown as {
        solana?: { connect: () => Promise<{ publicKey: { toString: () => string } }> };
      }
    ).solana;
    if (!provider) {
      alert("Install Phantom or Solflare browser extension to sign Solana transactions.");
      return;
    }
    const resp = await provider.connect();
    setWalletPubkey(resp.publicKey.toString());
  };

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Institutional Bar */}
      <header className="border-b border-[#1f2b3d] bg-[#0b1018]/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-100">
                  TailGuard Quant
                </h1>
                <span className="rounded px-1.5 py-0.5 text-[10px] font-mono-num uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {mode}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Survivorship-Free Solana Backtester &amp; Net Cross-Venue Basis Terminal
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:block">
              <CoinGeckoBadge />
            </div>
            <button
              onClick={connectWallet}
              className="inline-flex items-center gap-2 rounded-lg bg-[#141e2e] hover:bg-[#1d2b40] border border-[#2b3e5b] px-3 py-1.5 text-xs font-medium text-slate-100 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5 text-sky-400" />
              {walletPubkey
                ? `${walletPubkey.slice(0, 4)}...${walletPubkey.slice(-4)}`
                : "Connect Solana Wallet"}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Tab Switcher */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#1f2b3d] pb-3">
          <TabButton
            active={tab === "backtest"}
            onClick={() => setTab("backtest")}
            icon={<BarChart3 className="w-4 h-4" />}
            label="1. Survivorship-Free Backtester"
          />
          <TabButton
            active={tab === "basis"}
            onClick={() => setTab("basis")}
            icon={<Activity className="w-4 h-4" />}
            label="2. Net Cross-Venue Basis & Blinks"
          />
          <TabButton
            active={tab === "telemetry"}
            onClick={() => setTab("telemetry")}
            icon={<Shield className="w-4 h-4" />}
            label="3. CoinGecko Telemetry & Wallet Audit"
          />
        </div>

        {tab === "backtest" && <BacktestPanel />}
        {tab === "basis" && (
          <BasisScanner
            walletPubkey={walletPubkey}
            onConnectWallet={connectWallet}
          />
        )}
        {tab === "telemetry" && <TelemetryPanel />}
      </main>

      {/* Footer */}
      <footer className="border-t border-[#1f2b3d] py-4 mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            TailGuard Quant · Built on Go, ClickHouse, Valkey, Next.js &amp; Solana Jupiter/Actions
          </span>
          <CoinGeckoBadge compact />
        </div>
      </footer>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition cursor-pointer ${
        active
          ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40"
          : "bg-[#0f151f] text-slate-400 border border-[#1f2b3d] hover:text-slate-200"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
