package quant

import (
	"fmt"
	"math"
	"sort"
	"strings"

	"tailguard-quant/internal/coingecko"
)

type AssetVenueSnapshot struct {
	Pool                coingecko.PoolRecord
	Tickers             []coingecko.VenueTicker
	JupiterImpactBps    float64 // optional real Jupiter quote impact; <=0 falls back to AMM reserve depth
	MintAuthoritySafe   bool
	FreezeAuthoritySafe bool
	OnChainChecked      bool
	OnChainRiskLevel    string   // SAFE | CAUTION | HIGH_RISK | UNVERIFIED
	RiskyExtensions     []string // Token-2022 issuer-control extensions found on the mint
	RiskReasons         []string
}

type BasisOpportunity struct {
	PoolAddress         string   `json:"pool_address"`
	BaseMint            string   `json:"base_mint"`
	Symbol              string   `json:"symbol"`
	AssetClass          string   `json:"asset_class"`
	SolanaDex           string   `json:"solana_dex"`
	SolanaPriceUSD      float64  `json:"solana_price_usd"`
	RefVenue            string   `json:"ref_venue"`
	RefPriceUSD         float64  `json:"ref_price_usd"`
	GrossBps            float64  `json:"gross_bps"`
	EstSlippageBps      float64  `json:"est_slippage_bps"`
	NetBps              float64  `json:"net_bps"`
	Direction           string   `json:"direction"` // BUY_SOLANA_DEX | SELL_SOLANA_DEX | NEUTRAL
	ReserveUSD          float64  `json:"reserve_usd"`
	Volume24hUSD        float64  `json:"volume_24h_usd"`
	GTScore             float64  `json:"gt_score"`
	MintAuthoritySafe   bool     `json:"mint_authority_safe"`
	FreezeAuthoritySafe bool     `json:"freeze_authority_safe"`
	OnChainChecked      bool     `json:"on_chain_checked"`
	OnChainRiskLevel    string   `json:"on_chain_risk_level"`
	RiskyExtensions     []string `json:"risky_extensions"`
	RiskReasons         []string `json:"risk_reasons"`
	QuoteOutlier        bool     `json:"quote_outlier"`
	DeviationBps        float64  `json:"deviation_from_consensus_bps"`
	ConsensusPriceUSD   float64  `json:"consensus_price_usd,omitempty"`
	Executable          bool     `json:"executable"`
	ExecutionBlocked    string   `json:"execution_blocked_reason,omitempty"`
}

// OutlierVetoBps: a venue printing further than this from the cross-pool
// median for the same asset is quoting, not trading. Without this guard a
// scanner reports 400 bps of "risk-free" edge on SOL from one broken DEX.
const OutlierVetoBps = 150.0

// crossPoolMedians returns the median live DEX price per CoinGecko coin id,
// for assets quoted by at least three independent Solana pools.
func crossPoolMedians(inputs []AssetVenueSnapshot) map[string]float64 {
	byID := map[string][]float64{}
	for _, in := range inputs {
		id := in.Pool.CoinGeckoCoinID
		if id == "" || in.Pool.PriceUSD <= 0 {
			continue
		}
		byID[id] = append(byID[id], in.Pool.PriceUSD)
	}
	out := map[string]float64{}
	for id, prices := range byID {
		if len(prices) < 3 {
			continue
		}
		sorted := append([]float64(nil), prices...)
		sort.Float64s(sorted)
		mid := len(sorted) / 2
		if len(sorted)%2 == 1 {
			out[id] = sorted[mid]
		} else {
			out[id] = (sorted[mid-1] + sorted[mid]) / 2
		}
	}
	return out
}

func ComputeBasisOpportunities(inputs []AssetVenueSnapshot, tradeSizeUSD float64) []BasisOpportunity {
	if tradeSizeUSD <= 0 {
		tradeSizeUSD = 1000
	}
	medians := crossPoolMedians(inputs)

	out := make([]BasisOpportunity, 0, len(inputs))
	for _, in := range inputs {
		if in.Pool.PriceUSD <= 0 {
			continue
		}
		refPrice, refVenue := weightedTrustedUSDReference(in.Tickers)
		if refPrice <= 0 {
			continue
		}

		// Reject extreme data-feed glitches (>25% single-hop mismatch on major tokens with tiny ref)
		signedBps := ((refPrice - in.Pool.PriceUSD) / in.Pool.PriceUSD) * 10000.0
		if math.IsNaN(signedBps) || math.IsInf(signedBps, 0) {
			continue
		}
		grossAbs := math.Abs(signedBps)
		if grossAbs > 5000 {
			continue
		}

		slipBps := in.JupiterImpactBps
		if slipBps <= 0 {
			slipBps = calcSlippageBps(tradeSizeUSD, in.Pool.ReserveUSD)
		}
		priorityAndFeeBps := 12.0 // Solana priority fee + venue taker buffer
		netBps := grossAbs - slipBps - priorityAndFeeBps

		direction := "NEUTRAL"
		if netBps > 5 {
			if signedBps > 0 {
				direction = "BUY_SOLANA_DEX"
			} else {
				direction = "SELL_SOLANA_DEX"
			}
		}

		// Fail CLOSED. An opportunity is executable only when Solana mainnet
		// RPC actually confirmed the mint is clean. "Not checked" is never
		// treated as "safe" — that is how arb bots walk into honeypots.
		risk := in.OnChainRiskLevel
		if risk == "" {
			risk = "UNVERIFIED"
		}
		profitable := netBps > 5 && in.Pool.ReserveUSD >= 5000
		onChainClear := in.OnChainChecked && risk == "SAFE"

		consensus, hasConsensus := medians[in.Pool.CoinGeckoCoinID]
		deviationBps := 0.0
		quoteOutlier := false
		if hasConsensus && consensus > 0 {
			deviationBps = math.Abs((in.Pool.PriceUSD - consensus) / consensus * 10000)
			quoteOutlier = deviationBps > OutlierVetoBps
		}

		executable := profitable && onChainClear && !quoteOutlier

		blocked := ""
		switch {
		case !profitable:
		case quoteOutlier:
			blocked = fmt.Sprintf(
				"Quote outlier: this venue prints %.0f bps away from the median of every other Solana pool for this asset — a broken quote, not an edge",
				deviationBps)
		case !onChainClear:
			if in.OnChainChecked {
				blocked = "On-chain veto (" + risk + "): issuer retains control of this mint"
				if len(in.RiskReasons) > 0 {
					blocked = "On-chain veto (" + risk + "): " + in.RiskReasons[0]
				}
			} else {
				blocked = "On-chain veto: Solana mainnet RPC could not verify this mint"
			}
		}

		out = append(out, BasisOpportunity{
			PoolAddress:         in.Pool.PoolAddress,
			BaseMint:            in.Pool.BaseMint,
			Symbol:              in.Pool.BaseSymbol,
			AssetClass:          in.Pool.AssetClass,
			SolanaDex:           in.Pool.DexID,
			SolanaPriceUSD:      round4(in.Pool.PriceUSD),
			RefVenue:            refVenue,
			RefPriceUSD:         round4(refPrice),
			GrossBps:            round2(grossAbs),
			EstSlippageBps:      round2(slipBps + priorityAndFeeBps),
			NetBps:              round2(netBps),
			Direction:           direction,
			ReserveUSD:          round2(in.Pool.ReserveUSD),
			Volume24hUSD:        round2(in.Pool.Volume24hUSD),
			GTScore:             round2(in.Pool.GTScore),
			MintAuthoritySafe:   in.MintAuthoritySafe,
			FreezeAuthoritySafe: in.FreezeAuthoritySafe,
			OnChainChecked:      in.OnChainChecked,
			OnChainRiskLevel:    risk,
			RiskyExtensions:     in.RiskyExtensions,
			RiskReasons:         in.RiskReasons,
			QuoteOutlier:        quoteOutlier,
			DeviationBps:        round2(deviationBps),
			ConsensusPriceUSD:   round4(consensus),
			Executable:          executable,
			ExecutionBlocked:    blocked,
		})
	}

	sort.Slice(out, func(i, j int) bool {
		return out[i].NetBps > out[j].NetBps
	})
	return out
}

func weightedTrustedUSDReference(tickers []coingecko.VenueTicker) (float64, string) {
	var sumPV, sumV float64
	topVenue := ""
	topVol := 0.0

	for _, tk := range tickers {
		if tk.IsStale || tk.IsAnomaly {
			continue
		}
		if strings.EqualFold(tk.TrustScore, "red") {
			continue
		}
		if tk.VolumeUSD < 1000 || tk.LastUSD <= 0 {
			continue
		}
		target := strings.ToUpper(strings.TrimSpace(tk.Target))
		if target != "USD" && target != "USDT" && target != "USDC" && target != "FDUSD" && target != "PYUSD" {
			continue
		}
		sumPV += tk.LastUSD * tk.VolumeUSD
		sumV += tk.VolumeUSD
		if tk.VolumeUSD > topVol {
			topVol = tk.VolumeUSD
			topVenue = tk.MarketName
		}
	}
	if sumV <= 0 {
		return 0, ""
	}
	if topVenue == "" {
		topVenue = "CoinGecko VWAP"
	}
	return sumPV / sumV, topVenue
}

func round4(v float64) float64 {
	return math.Round(sanitize(v)*10000) / 10000
}
