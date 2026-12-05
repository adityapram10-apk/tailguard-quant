package quant

import (
	"encoding/json"
	"math"
	"testing"
	"time"

	"tailguard-quant/internal/coingecko"
	"tailguard-quant/internal/store"
)

func TestRunBacktest_ExposesSurvivorshipBiasDelta(t *testing.T) {
	t0 := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)

	makeSeries := func(addr, sym, status string, finalRes float64, prices []float64, reserves []float64, vols []float64) store.PoolSeries {
		cs := make([]coingecko.Candle, len(prices))
		for i, px := range prices {
			cs[i] = coingecko.Candle{
				PoolAddress:         addr,
				Timestamp:           t0.Add(time.Duration(i) * time.Hour),
				Open:                px,
				High:                px * 1.02,
				Low:                 px * 0.98,
				Close:               px,
				VolumeUSD:           vols[i],
				EstimatedReserveUSD: reserves[i],
			}
		}
		return store.PoolSeries{
			Pool: coingecko.PoolRecord{
				PoolAddress:    addr,
				BaseSymbol:     sym,
				AssetClass:     "long_tail",
				ReserveUSD:     finalRes,
				PeakReserveUSD: reserves[0],
				Status:         status,
			},
			Candles: cs,
		}
	}

	// Survivor pumps steadily (+60% over window) and keeps $200k reserve at end.
	surv := makeSeries(
		"PoolSurv", "SOLX", "active", 200000,
		[]float64{10, 10.5, 11.2, 12.0, 13.0, 14.5, 16.0},
		[]float64{180000, 185000, 190000, 195000, 198000, 200000, 200000},
		[]float64{25000, 30000, 45000, 50000, 60000, 70000, 80000},
	)

	// Rug pool starts healthy ($90k reserve, triggers breakout entry at bar 2), then collapses 95%.
	rug := makeSeries(
		"PoolRug", "MOONRUG", "dead", 400,
		[]float64{1.0, 1.05, 1.18, 1.25, 0.20, 0.06, 0.05},
		[]float64{90000, 92000, 95000, 80000, 8000, 600, 400},
		[]float64{20000, 25000, 45000, 40000, 15000, 100, 0},
	)

	res := RunBacktest(map[string]store.PoolSeries{
		"PoolSurv": surv,
		"PoolRug":  rug,
	}, BacktestRequest{
		Strategy:         "momentum_breakout",
		Cohort:           "all",
		TradeSizeUSD:     2500,
		EntryReturnPct:   5.0,
		HoldHours:        4,
		MinEntryVolUSD:   10000,
		SurvivorFloorUSD: 50000,
	})

	if res.Naive.TotalReturnPct <= res.TrueSurvivorshipFree.TotalReturnPct {
		t.Fatalf("expected Naive return (%.2f%%) > True Survivorship-Free return (%.2f%%)",
			res.Naive.TotalReturnPct, res.TrueSurvivorshipFree.TotalReturnPct)
	}
	if res.BiasInflationPct <= 0 {
		t.Fatalf("expected positive BiasInflationPct, got %.2f", res.BiasInflationPct)
	}
	if res.RugCasualties < 1 {
		t.Fatalf("expected at least 1 rug casualty caught in True pass, got %d", res.RugCasualties)
	}
}

func TestRunBacktest_ZeroReserveRugPoolNoNaN(t *testing.T) {
	t0 := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	zeroRug := store.PoolSeries{
		Pool: coingecko.PoolRecord{
			PoolAddress: "PoolZero",
			BaseSymbol:  "ZERO",
			AssetClass:  "long_tail",
			ReserveUSD:  0,
			Status:      "dead",
		},
		Candles: []coingecko.Candle{
			{PoolAddress: "PoolZero", Timestamp: t0, Open: 1, High: 1.1, Low: 0.9, Close: 1.0, VolumeUSD: 30000, EstimatedReserveUSD: 60000},
			{PoolAddress: "PoolZero", Timestamp: t0.Add(time.Hour), Open: 1.0, High: 1.2, Low: 1.0, Close: 1.15, VolumeUSD: 50000, EstimatedReserveUSD: 65000},
			{PoolAddress: "PoolZero", Timestamp: t0.Add(2 * time.Hour), Open: 1.15, High: 1.15, Low: 0.01, Close: 0.01, VolumeUSD: 0, EstimatedReserveUSD: 0},
			{PoolAddress: "PoolZero", Timestamp: t0.Add(3 * time.Hour), Open: 0.01, High: 0.01, Low: 0.01, Close: 0.01, VolumeUSD: 0, EstimatedReserveUSD: 0},
		},
	}

	res := RunBacktest(map[string]store.PoolSeries{"PoolZero": zeroRug}, BacktestRequest{
		Strategy:       "momentum_breakout",
		TradeSizeUSD:   5000,
		EntryReturnPct: 5.0,
		HoldHours:      2,
		MinEntryVolUSD: 10000,
	})

	if math.IsNaN(res.TrueSurvivorshipFree.TotalReturnPct) || math.IsInf(res.TrueSurvivorshipFree.TotalReturnPct, 0) {
		t.Fatalf("non-finite TotalReturnPct: %v", res.TrueSurvivorshipFree.TotalReturnPct)
	}
	if _, err := json.Marshal(res); err != nil {
		t.Fatalf("json.Marshal failed (possible NaN/Inf): %v", err)
	}
}
