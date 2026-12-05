"use client";

export function CoinGeckoBadge({ compact = false }: { compact?: boolean }) {
  return (
    <a
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1.5 rounded-full border border-[#2c3144] bg-[#1e2230] text-[#cfd6e4] hover:border-[#16c784]/60 hover:text-white transition ${
        compact ? "px-2.5 py-0.5 text-[11px]" : "px-3 py-1 text-xs font-medium"
      }`}
    >
      <span className="h-2 w-2 rounded-full bg-[#16c784]" />
      <span>Data by CoinGecko API</span>
    </a>
  );
}
