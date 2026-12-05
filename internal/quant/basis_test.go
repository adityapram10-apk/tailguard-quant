package quant

import (
	"testing"

	"tailguard-quant/internal/coingecko"
)

func TestComputeBasis_FiltersStaleAndNonUSDTickers(t *testing.T) {
	inputs := []AssetVenueSnapshot{
		{
			Pool: coingecko.PoolRecord{
				PoolAddress:     "SolPool1",
				DexID:           "raydium",
				BaseMint:        "So11111111111111111111111111111111111111112",
				BaseSymbol:      "SOL",
				CoinGeckoCoinID: "wrapped-solana",
				PriceUSD:        140.00,
				ReserveUSD:      2500000,
				Volume24hUSD:    15000000,
				GTScore:         90,
				Status:          "active",
			},
			Tickers: []coingecko.VenueTicker{
				{MarketName: "Binance", Base: "SOL", Target: "USDT", LastUSD: 142.80, VolumeUSD: 5000000, TrustScore: "green", IsStale: false},
				{MarketName: "StaleEx", Base: "SOL", Target: "USD", LastUSD: 300.00, VolumeUSD: 5000000, TrustScore: "green", IsStale: true},
				{MarketName: "ScamEx", Base: "SOL", Target: "USD", LastUSD: 999.00, VolumeUSD: 50, TrustScore: "red", IsStale: false},
				{MarketName: "NonStable", Base: "SOL", Target: "ETH", LastUSD: 0.05, VolumeUSD: 900000, TrustScore: "green", IsStale: false},
			},
			MintAuthoritySafe:   true,
			FreezeAuthoritySafe: true,
		},
	}

	opps := ComputeBasisOpportunities(inputs, 2500)
	if len(opps) != 1 {
		t.Fatalf("expected 1 opportunity, got %d", len(opps))
	}
	opp := opps[0]
	if opp.RefPriceUSD < 142.7 || opp.RefPriceUSD > 142.9 {
		t.Fatalf("expected RefPriceUSD ~142.80 from trusted USD ticker only, got %.4f", opp.RefPriceUSD)
	}
	// Gross spread = (142.80 - 140.00) / 140.00 = +200 bps
	if opp.GrossBps < 195 || opp.GrossBps > 205 {
		t.Fatalf("expected GrossBps ~200, got %.2f", opp.GrossBps)
	}
	if opp.NetBps >= opp.GrossBps {
		t.Fatalf("expected NetBps (%.2f) < GrossBps (%.2f) after slippage+fees", opp.NetBps, opp.GrossBps)
	}
	if opp.Direction != "BUY_SOLANA_DEX" {
		t.Fatalf("expected BUY_SOLANA_DEX when Solana DEX < global ref, got %q", opp.Direction)
	}
}
