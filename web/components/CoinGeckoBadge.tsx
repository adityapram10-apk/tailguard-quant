"use client";

export function CoinGeckoBadge({ compact = false }: { compact?: boolean }) {
  return (
    <a
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1.5 rounded-md border border-[#2c3144] bg-[#1e2230] text-[#cfd6e4] hover:border-[#3861fb] hover:text-white transition font-medium ${
        compact ? "px-2.5 py-0.5 text-[11px]" : "px-3 py-1 text-xs"
      }`}
    >
      <span>Data by CoinGecko API</span>
    </a>
  );
}
