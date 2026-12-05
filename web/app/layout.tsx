import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TailGuard Quant — Survivorship-Free Solana Backtester & Basis Terminal",
  description:
    "Institutional survivorship-free cohort backtesting and net-of-slippage cross-venue basis execution on Solana. Data by CoinGecko API.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#080c12] text-[#e6edf7]">{children}</body>
    </html>
  );
}
