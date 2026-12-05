"use client";

import { useState } from "react";
import { X, Wallet, ExternalLink, Eye, CheckCircle2 } from "lucide-react";

interface Props {
  open: boolean;
  connectedPubkey: string | null;
  onClose: () => void;
  onConnected: (pubkey: string, mode: "extension" | "watch") => void;
  onDisconnect: () => void;
}

const DEMO_WHALE_PUBKEY = "9DrvZvyWh1HuAoZxvYWMvkf2XCzryCpGgHqrMjyDWpmo";

export function WalletModal({
  open,
  connectedPubkey,
  onClose,
  onConnected,
  onDisconnect,
}: Props) {
  const [watchAddr, setWatchAddr] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  if (!open) return null;

  const connectExtension = async (name: "Phantom" | "Solflare") => {
    setStatus(null);
    const w = window as unknown as {
      solana?: { isPhantom?: boolean; connect: () => Promise<{ publicKey: { toString: () => string } }> };
      solflare?: { connect: () => Promise<void>; publicKey?: { toString: () => string } };
    };
    try {
      if (name === "Phantom" && w.solana?.connect) {
        const res = await w.solana.connect();
        onConnected(res.publicKey.toString(), "extension");
        onClose();
        return;
      }
      if (name === "Solflare" && w.solflare?.connect) {
        await w.solflare.connect();
        if (w.solflare.publicKey) {
          onConnected(w.solflare.publicKey.toString(), "extension");
          onClose();
          return;
        }
      }
      setStatus(
        `${name} extension not detected in this browser. Install it below or use Watch-Only Mode to test immediately.`
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : "Wallet connection cancelled.");
    }
  };

  const handleWatchConnect = (addr: string) => {
    const clean = addr.trim();
    if (clean.length < 32 || clean.length > 44) {
      setStatus("Enter a valid Solana base58 wallet address (32-44 chars).");
      return;
    }
    onConnected(clean, "watch");
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#222531] bg-[#171924] p-6 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-[#3861fb]/20 text-[#6188ff] flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Connect Solana Wallet</h3>
              <p className="text-[11px] text-[#808a9d]">
                Non-custodial Jupiter v6 signing or instant watch-only audit
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-[#222531] text-[#808a9d] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {connectedPubkey && (
          <div className="rounded-xl border border-[#16c784]/30 bg-[#16c784]/10 p-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[#16c784] font-mono-num">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {connectedPubkey.slice(0, 6)}...{connectedPubkey.slice(-6)}
              </span>
            </div>
            <button
              onClick={() => {
                onDisconnect();
                onClose();
              }}
              className="text-xs font-semibold text-[#ea3943] hover:underline cursor-pointer"
            >
              Disconnect
            </button>
          </div>
        )}

        {/* Browser Extensions */}
        <div className="space-y-2">
          <button
            onClick={() => connectExtension("Phantom")}
            className="w-full flex items-center justify-between rounded-xl border border-[#222531] bg-[#0d1421] hover:border-[#3861fb] px-4 py-3 text-sm font-semibold text-white transition cursor-pointer"
          >
            <span>Phantom Wallet</span>
            <span className="text-[11px] text-[#6188ff]">Recommended</span>
          </button>
          <button
            onClick={() => connectExtension("Solflare")}
            className="w-full flex items-center justify-between rounded-xl border border-[#222531] bg-[#0d1421] hover:border-[#3861fb] px-4 py-3 text-sm font-semibold text-white transition cursor-pointer"
          >
            <span>Solflare Wallet</span>
            <span className="text-[11px] text-[#808a9d]">Solana Native</span>
          </button>
        </div>

        {status && (
          <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-200 space-y-2">
            <p>{status}</p>
            <div className="flex gap-3 text-[11px]">
              <a
                href="https://phantom.app/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#6188ff] hover:underline"
              >
                Get Phantom <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://solflare.com/"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#6188ff] hover:underline"
              >
                Get Solflare <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        )}

        {/* Watch-Only / Demo Wallet */}
        <div className="border-t border-[#222531] pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#a1a7bb]">
              <Eye className="w-3.5 h-3.5" /> Watch-Only / Judge Demo Mode
            </span>
            <button
              onClick={() => handleWatchConnect(DEMO_WHALE_PUBKEY)}
              className="text-[11px] font-semibold text-[#6188ff] hover:underline cursor-pointer"
            >
              Use Top Whale Wallet
            </button>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={watchAddr}
              onChange={(e) => setWatchAddr(e.target.value)}
              placeholder="Paste any Solana wallet address..."
              className="flex-1 rounded-lg bg-[#0d1421] border border-[#222531] focus:border-[#3861fb] px-3 py-2 text-xs font-mono-num text-white outline-none"
            />
            <button
              onClick={() => handleWatchConnect(watchAddr)}
              className="rounded-lg bg-[#3861fb] hover:bg-[#4c72ff] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Load
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
