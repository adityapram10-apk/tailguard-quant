package quant

import (
	"testing"

	"tailguard-quant/internal/coingecko"
)

func TestEvaluateTokenSignal_FlagsWhaleTrapAndRewardsSmartBuyFlow(t *testing.T) {
	// Case 1: High whale concentration + dead reserve + heavy sell pressure -> AVOID_TRAP
	trap := EvaluateTokenSignal(SignalInput{
		Pool: coingecko.PoolRecord{
			BaseSymbol:   "RUGX",
			ReserveUSD:   1200,
			Volume24hUSD: 5000,
			GTScore:      42,
			Status:       "dead",
		},
		Holders: []coingecko.TokenHolder{
			{Rank: 1, Address: "Whale1", Percentage: 48.5, ValueUSD: 50000},
			{Rank: 2, Address: "Whale2", Percentage: 24.0, ValueUSD: 25000},
		},
		Trades: []coingecko.TokenTrade{
			{Kind: "sell", VolumeUSD: 8000},
			{Kind: "buy", VolumeUSD: 1000},
		},
	})
	if trap.Verdict != "AVOID_TRAP" {
		t.Fatalf("expected AVOID_TRAP for concentrated dead pool, got %q (score=%d)", trap.Verdict, trap.AlphaScore)
	}
	if trap.Top10ConcentrationPct < 70 {
		t.Fatalf("expected Top10ConcentrationPct >= 70, got %.2f", trap.Top10ConcentrationPct)
	}

	// Case 2: Deep reserve, high GT score, low concentration, strong buy flow -> STRONG_BUY or ACCUMULATE
	bull := EvaluateTokenSignal(SignalInput{
		Pool: coingecko.PoolRecord{
			BaseSymbol:   "SOL",
			ReserveUSD:   5000000,
			Volume24hUSD: 40000000,
			GTScore:      90,
			Status:       "active",
		},
		Holders: []coingecko.TokenHolder{
			{Rank: 1, Address: "H1", Percentage: 6.0, ValueUSD: 1000000},
			{Rank: 2, Address: "H2", Percentage: 4.5, ValueUSD: 800000},
		},
		Trades: []coingecko.TokenTrade{
			{Kind: "buy", VolumeUSD: 90000},
			{Kind: "sell", VolumeUSD: 25000},
		},
		MintAuthoritySafe:   true,
		FreezeAuthoritySafe: true,
	})
	if bull.Verdict != "STRONG_BUY" && bull.Verdict != "ACCUMULATE" {
		t.Fatalf("expected STRONG_BUY/ACCUMULATE for healthy high-buy-flow pool, got %q (score=%d)", bull.Verdict, bull.AlphaScore)
	}
	if bull.MaxSafeOrderUSD <= 0 {
		t.Fatalf("expected positive MaxSafeOrderUSD, got %.2f", bull.MaxSafeOrderUSD)
	}
}
