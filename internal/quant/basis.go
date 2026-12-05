package quant

import (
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
}

type BasisOpportunity struct {
	PoolAddress         string  `json:"pool_address"`
	BaseMint            string  `json:"base_mint"`
	Symbol              string  `json:"symbol"`
	AssetClass          string  `json:"asset_class"`
	SolanaDex           string  `json:"solana_dex"`
	SolanaPriceUSD      float64 `json:"solana_price_usd"`
	RefVenue            string  `json:"ref_venue"`
	RefPriceUSD         float64 `json:"ref_price_usd"`
	GrossBps            float64 `json:"gross_bps"`
	EstSlippageBps      float64 `json:"est_slippage_bps"`
	NetBps              float64 `json:"net_bps"`
	Direction           string  `json:"direction"` // BUY_SOLANA_DEX | SELL_SOLANA_DEX | NEUTRAL
	ReserveUSD          float64 `json:"reserve_usd"`
	Volume24hUSD        float64 `json:"volume_24h_usd"`
	GTScore             float64 `json:"gt_score"`
	MintAuthoritySafe   bool    `json:"mint_authority_safe"`
	FreezeAuthoritySafe bool    `json:"freeze_authority_safe"`
	OnChainChecked      bool    `json:"on_chain_checked"`
	Executable          bool    `json:"executable"`
}

func ComputeBasisOpportunities(inputs []AssetVenueSnapshot, tradeSizeUSD float64) []BasisOpportunity {
	if tradeSizeUSD <= 0 {
		tradeSizeUSD = 1000
	}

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

		executable := netBps > 5 && in.Pool.ReserveUSD >= 5000 && (!in.OnChainChecked || (in.MintAuthoritySafe && in.FreezeAuthoritySafe))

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
			Executable:          executable,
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
