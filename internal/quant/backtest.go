package quant

import (
	"math"
	"sort"
	"time"

	"tailguard-quant/internal/store"
)

type BacktestRequest struct {
	Strategy         string  `json:"strategy"` // momentum_breakout | dip_mean_reversion
	Cohort           string  `json:"cohort"`   // all | long_tail | tokenized_rwa | major
	TradeSizeUSD     float64 `json:"trade_size_usd"`
	EntryReturnPct   float64 `json:"entry_return_pct"`
	HoldHours        int     `json:"hold_hours"`
	MinEntryVolUSD   float64 `json:"min_entry_vol_usd"`
	SurvivorFloorUSD float64 `json:"survivor_floor_usd"`
}

type EquityPoint struct {
	Timestamp string  `json:"ts"`
	Equity    float64 `json:"equity"`
}

type MetricsAndCurve struct {
	TotalReturnPct float64       `json:"total_return_pct"`
	MaxDrawdownPct float64       `json:"max_drawdown_pct"`
	WinRatePct     float64       `json:"win_rate_pct"`
	SharpeRatio    float64       `json:"sharpe_ratio"`
	TradesCount    int           `json:"trades_count"`
	PoolsEvaluated int           `json:"pools_evaluated"`
	EquityCurve    []EquityPoint `json:"equity_curve"`
}

type TradeForensic struct {
	PoolAddress    string  `json:"pool_address"`
	Symbol         string  `json:"symbol"`
	PoolStatus     string  `json:"pool_status"`
	EntryTime      string  `json:"entry_time"`
	ExitTime       string  `json:"exit_time"`
	EntryPriceUSD  float64 `json:"entry_price_usd"`
	ExitPriceUSD   float64 `json:"exit_price_usd"`
	SlippageBps    float64 `json:"slippage_bps"`
	NetReturnPct   float64 `json:"net_return_pct"`
	IncludedInNaive bool   `json:"included_in_naive"`
	RugCasualty    bool    `json:"rug_casualty"`
}

type BacktestComparison struct {
	Request              BacktestRequest `json:"request"`
	Naive                MetricsAndCurve `json:"naive"`
	TrueSurvivorshipFree MetricsAndCurve `json:"true_survivorship_free"`
	BiasInflationPct     float64         `json:"bias_inflation_pct"`
	RugCasualties        int             `json:"rug_casualties"`
	ForensicTrades       []TradeForensic `json:"forensic_trades"`
}

func RunBacktest(series map[string]store.PoolSeries, req BacktestRequest) BacktestComparison {
	if req.Strategy == "" {
		req.Strategy = "momentum_breakout"
	}
	if req.TradeSizeUSD <= 0 {
		req.TradeSizeUSD = 2500
	}
	if req.EntryReturnPct <= 0 {
		req.EntryReturnPct = 3.0
	}
	if req.HoldHours <= 0 {
		req.HoldHours = 12
	}
	if req.MinEntryVolUSD <= 0 {
		req.MinEntryVolUSD = 2000
	}
	if req.SurvivorFloorUSD <= 0 {
		req.SurvivorFloorUSD = 50000
	}

	keys := make([]string, 0, len(series))
	for k := range series {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	naiveTrades := make([]TradeForensic, 0)
	trueTrades := make([]TradeForensic, 0)
	naivePools := 0
	truePools := 0
	rugCasualties := 0

	for _, addr := range keys {
		ps := series[addr]
		if len(ps.Candles) < 3 {
			continue
		}
		truePools++
		isCurrentSurvivor := ps.Pool.ReserveUSD >= req.SurvivorFloorUSD && ps.Pool.Status == "active"
		if isCurrentSurvivor {
			naivePools++
		}

		// Scan bar-by-bar for non-overlapping signals
		i := 1
		for i < len(ps.Candles)-1 {
			prev := ps.Candles[i-1]
			cur := ps.Candles[i]
			if prev.Close <= 0 || cur.Close <= 0 || cur.VolumeUSD < req.MinEntryVolUSD {
				i++
				continue
			}

			barRetPct := ((cur.Close - prev.Close) / prev.Close) * 100.0
			triggered := false
			switch req.Strategy {
			case "dip_mean_reversion":
				triggered = barRetPct <= -req.EntryReturnPct
			default: // momentum_breakout
				triggered = barRetPct >= req.EntryReturnPct
			}
			if !triggered {
				i++
				continue
			}

			exitIdx := i + req.HoldHours
			if exitIdx >= len(ps.Candles) {
				exitIdx = len(ps.Candles) - 1
			}
			exitCandle := ps.Candles[exitIdx]

			grossRet := (exitCandle.Close - cur.Close) / cur.Close
			// Pass 1: Naive Survivor-Only (ignores pools that died later; assumes flat 30 bps slippage)
			if isCurrentSurvivor {
				naiveNet := sanitize((grossRet - 0.0060) * 100.0)
				naiveTrades = append(naiveTrades, TradeForensic{
					PoolAddress:     addr,
					Symbol:          ps.Pool.BaseSymbol,
					PoolStatus:      ps.Pool.Status,
					EntryTime:       cur.Timestamp.UTC().Format(time.RFC3339),
					ExitTime:        exitCandle.Timestamp.UTC().Format(time.RFC3339),
					EntryPriceUSD:   sanitize(cur.Close),
					ExitPriceUSD:    sanitize(exitCandle.Close),
					SlippageBps:     60,
					NetReturnPct:    naiveNet,
					IncludedInNaive: true,
				})
			}

			// Pass 2: True Survivorship-Free + Dynamic AMM Reserve-Depth Slippage
			entrySlipBps := calcSlippageBps(req.TradeSizeUSD, cur.EstimatedReserveUSD)
			exitSlipBps := calcSlippageBps(req.TradeSizeUSD, exitCandle.EstimatedReserveUSD)
			if exitCandle.VolumeUSD <= 0 && exitCandle.EstimatedReserveUSD < 1000 {
				exitSlipBps = 9900
			}
			totalSlipBps := math.Min(entrySlipBps+exitSlipBps, 9900)
			trueNetRatio := (1.0+grossRet)*(1.0-totalSlipBps/10000.0) - 1.0
			if trueNetRatio < -0.99 {
				trueNetRatio = -0.99
			}
			trueNetPct := sanitize(trueNetRatio * 100.0)
			isRug := ps.Pool.Status != "active" && (trueNetPct <= -40.0 || exitCandle.EstimatedReserveUSD < 1000)
			if isRug {
				rugCasualties++
			}

			trueTrades = append(trueTrades, TradeForensic{
				PoolAddress:     addr,
				Symbol:          ps.Pool.BaseSymbol,
				PoolStatus:      ps.Pool.Status,
				EntryTime:       cur.Timestamp.UTC().Format(time.RFC3339),
				ExitTime:        exitCandle.Timestamp.UTC().Format(time.RFC3339),
				EntryPriceUSD:   sanitize(cur.Close),
				ExitPriceUSD:    sanitize(exitCandle.Close),
				SlippageBps:     sanitize(totalSlipBps),
				NetReturnPct:    trueNetPct,
				IncludedInNaive: isCurrentSurvivor,
				RugCasualty:     isRug,
			})

			i = exitIdx + 1
		}
	}

	sort.Slice(naiveTrades, func(i, j int) bool { return naiveTrades[i].ExitTime < naiveTrades[j].ExitTime })
	sort.Slice(trueTrades, func(i, j int) bool { return trueTrades[i].ExitTime < trueTrades[j].ExitTime })

	naiveMetrics := summarizeTrades(naiveTrades, naivePools)
	trueMetrics := summarizeTrades(trueTrades, truePools)

	// Sort forensic trades worst-first so dead/rugged casualties surface immediately
	forensic := make([]TradeForensic, len(trueTrades))
	copy(forensic, trueTrades)
	sort.Slice(forensic, func(i, j int) bool {
		if forensic[i].RugCasualty != forensic[j].RugCasualty {
			return forensic[i].RugCasualty
		}
		return forensic[i].NetReturnPct < forensic[j].NetReturnPct
	})
	if len(forensic) > 40 {
		forensic = forensic[:40]
	}

	return BacktestComparison{
		Request:              req,
		Naive:                naiveMetrics,
		TrueSurvivorshipFree: trueMetrics,
		BiasInflationPct:     sanitize(naiveMetrics.TotalReturnPct - trueMetrics.TotalReturnPct),
		RugCasualties:        rugCasualties,
		ForensicTrades:       forensic,
	}
}

func calcSlippageBps(tradeUSD, reserveUSD float64) float64 {
	if reserveUSD <= 0 || math.IsNaN(reserveUSD) || math.IsInf(reserveUSD, 0) {
		return 9900
	}
	impactBps := (tradeUSD / (2.0 * reserveUSD)) * 10000.0
	total := impactBps + 30.0 // 30 bps AMM swap fee
	if total < 30.0 {
		return 30.0
	}
	if total > 9900.0 {
		return 9900.0
	}
	return sanitize(total)
}

func summarizeTrades(trades []TradeForensic, poolsCount int) MetricsAndCurve {
	equity := 100.0
	peak := 100.0
	maxDD := 0.0
	wins := 0
	rets := make([]float64, 0, len(trades))
	curve := make([]EquityPoint, 0, len(trades)+1)
	curve = append(curve, EquityPoint{Timestamp: "START", Equity: 100.0})

	for _, tr := range trades {
		r := tr.NetReturnPct / 100.0
		// Equal-weight 10% portfolio allocation per signal to prevent single-trade wipeout distortion
		portRet := r * 0.10
		equity = equity * (1.0 + portRet)
		if equity < 1.0 {
			equity = 1.0
		}
		if equity > peak {
			peak = equity
		}
		dd := ((peak - equity) / peak) * 100.0
		if dd > maxDD {
			maxDD = dd
		}
		if tr.NetReturnPct > 0 {
			wins++
		}
		rets = append(rets, portRet)
		curve = append(curve, EquityPoint{
			Timestamp: tr.ExitTime,
			Equity:    round2(equity),
		})
	}

	winRate := 0.0
	if len(trades) > 0 {
		winRate = (float64(wins) / float64(len(trades))) * 100.0
	}
	sharpe := computeSharpe(rets)

	return MetricsAndCurve{
		TotalReturnPct: round2(equity - 100.0),
		MaxDrawdownPct: round2(maxDD),
		WinRatePct:     round2(winRate),
		SharpeRatio:    round2(sharpe),
		TradesCount:    len(trades),
		PoolsEvaluated: poolsCount,
		EquityCurve:    curve,
	}
}

func computeSharpe(rets []float64) float64 {
	if len(rets) < 2 {
		return 0
	}
	mean := 0.0
	for _, r := range rets {
		mean += r
	}
	mean /= float64(len(rets))

	variance := 0.0
	for _, r := range rets {
		d := r - mean
		variance += d * d
	}
	variance /= float64(len(rets) - 1)
	std := math.Sqrt(variance)
	if std <= 1e-9 {
		return 0
	}
	return sanitize((mean / std) * math.Sqrt(float64(len(rets))))
}

func sanitize(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return 0
	}
	return v
}

func round2(v float64) float64 {
	return math.Round(sanitize(v)*100) / 100
}
