package quant

import (
	"fmt"
	"math"

	"tailguard-quant/internal/coingecko"
)

type SignalInput struct {
	Pool                coingecko.PoolRecord
	Holders             []coingecko.TokenHolder
	Traders             []coingecko.TopTrader
	Trades              []coingecko.TokenTrade
	MintAuthoritySafe   bool
	FreezeAuthoritySafe bool
}

type TokenSignal struct {
	AlphaScore            int      `json:"alpha_score"` // 0 - 100
	Verdict               string   `json:"verdict"`     // STRONG_BUY | ACCUMULATE | WATCH | AVOID_TRAP
	Top10ConcentrationPct float64  `json:"top10_concentration_pct"`
	BuyPressurePct        float64  `json:"buy_pressure_pct"`
	BuyVolumeUSD          float64  `json:"buy_volume_usd"`
	SellVolumeUSD         float64  `json:"sell_volume_usd"`
	MaxSafeOrderUSD       float64  `json:"max_safe_order_usd"`
	ActionReasons         []string `json:"action_reasons"`
}

func EvaluateTokenSignal(in SignalInput) TokenSignal {
	score := 50.0
	reasons := make([]string, 0, 5)

	// 1. Liquidity depth & survival status
	if in.Pool.Status != "active" || in.Pool.ReserveUSD < 5000 {
		score -= 35
		reasons = append(reasons, fmt.Sprintf("Critical liquidity risk: pool reserve is only $%.0f (%s)", in.Pool.ReserveUSD, in.Pool.Status))
	} else if in.Pool.ReserveUSD >= 500000 {
		score += 18
		reasons = append(reasons, fmt.Sprintf("Deep Solana DEX liquidity ($%.2fM TVL) supports low-slippage execution", in.Pool.ReserveUSD/1e6))
	} else {
		score += 6
	}

	// 2. GeckoTerminal Trust Score
	if in.Pool.GTScore >= 75 {
		score += 12
	} else if in.Pool.GTScore > 0 && in.Pool.GTScore < 55 {
		score -= 12
		reasons = append(reasons, fmt.Sprintf("Low CoinGecko GT Trust Score (%.0f/100)", in.Pool.GTScore))
	}

	// 3. Top-10 Whale concentration
	top10 := 0.0
	for i, h := range in.Holders {
		if i >= 10 {
			break
		}
		top10 += h.Percentage
	}
	if top10 > 60 {
		score -= 22
		reasons = append(reasons, fmt.Sprintf("Whale dump hazard: top 10 wallets control %.1f%% of token supply", top10))
	} else if top10 > 0 && top10 <= 30 {
		score += 10
		reasons = append(reasons, fmt.Sprintf("Healthy holder distribution: top 10 wallets hold %.1f%%", top10))
	}

	// 4. Live Smart-Money / Recent Trade Flow (Buy vs Sell USD)
	var buyVol, sellVol float64
	for _, tr := range in.Trades {
		if tr.Kind == "buy" {
			buyVol += tr.VolumeUSD
		} else if tr.Kind == "sell" {
			sellVol += tr.VolumeUSD
		}
	}
	buyPct := 50.0
	if buyVol+sellVol > 0 {
		buyPct = (buyVol / (buyVol + sellVol)) * 100.0
		if buyPct >= 62 {
			score += 15
			reasons = append(reasons, fmt.Sprintf("Strong live accumulation: %.0f%% of recent DEX flow is net buying ($%.0f)", buyPct, buyVol))
		} else if buyPct <= 35 {
			score -= 15
			reasons = append(reasons, fmt.Sprintf("Heavy distribution: %.0f%% of recent DEX flow is selling ($%.0f)", 100-buyPct, sellVol))
		}
	}

	if !in.MintAuthoritySafe && in.Pool.ReserveUSD < 100000 {
		score -= 8
		reasons = append(reasons, "On-chain SPL mint authority is still active")
	}

	clamped := int(math.Round(math.Max(0, math.Min(100, score))))
	verdict := "WATCH"
	switch {
	case clamped >= 78 && in.Pool.Status == "active":
		verdict = "STRONG_BUY"
	case clamped >= 62 && in.Pool.Status == "active":
		verdict = "ACCUMULATE"
	case clamped < 42 || in.Pool.Status != "active":
		verdict = "AVOID_TRAP"
	}

	// Max order size keeping single-sided AMM price impact <= 1% (100 bps)
	maxSafe := round2(in.Pool.ReserveUSD * 0.02)
	if in.Pool.Status != "active" {
		maxSafe = 0
	}

	return TokenSignal{
		AlphaScore:            clamped,
		Verdict:               verdict,
		Top10ConcentrationPct: round2(top10),
		BuyPressurePct:        round2(buyPct),
		BuyVolumeUSD:          round2(buyVol),
		SellVolumeUSD:         round2(sellVol),
		MaxSafeOrderUSD:       maxSafe,
		ActionReasons:         reasons,
	}
}
