"use client";

export function CoinGeckoBadge({ compact = false }: { compact?: boolean }) {
  return (
    <a
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 transition ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-3 py-1 text-xs font-medium"
      }`}
    >
      <span className="h-2 w-2 rounded-full bg-emerald-400" />
      <span>Data by CoinGecko API</span>
    </a>
  );
}
