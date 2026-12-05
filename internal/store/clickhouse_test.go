package store

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"tailguard-quant/internal/coingecko"
)

func TestInMemoryAndClickHouseCodec_SeedRoundTrip(t *testing.T) {
	dir := t.TempDir()
	seedFile := filepath.Join(dir, "seed.json.gz")

	t0 := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	bundle := SeedBundle{
		GeneratedAt: t0,
		Source:      "coingecko-analyst-snapshot",
		Pools: []coingecko.PoolRecord{
			{
				PoolAddress:    "PoolSurv1",
				DexID:          "raydium",
				BaseMint:       "So11111111111111111111111111111111111111112",
				BaseSymbol:     "SOL",
				AssetClass:     "major",
				PriceUSD:       180,
				ReserveUSD:     500000,
				PeakReserveUSD: 500000,
				Volume24hUSD:   900000,
				Status:         "active",
				UpdatedAt:      t0,
			},
			{
				PoolAddress:    "PoolRug1",
				DexID:          "raydium",
				BaseMint:       "RugMint111111111111111111111111111111111111",
				BaseSymbol:     "RUGX",
				AssetClass:     "long_tail",
				PriceUSD:       0.0001,
				ReserveUSD:     400,
				PeakReserveUSD: 80000,
				Volume24hUSD:   12,
				Status:         "dead",
				UpdatedAt:      t0,
			},
		},
		Candles: map[string][]coingecko.Candle{
			"PoolSurv1": {
				{PoolAddress: "PoolSurv1", Timestamp: t0.Add(time.Hour), Open: 181, High: 185, Low: 180, Close: 184, VolumeUSD: 50000, EstimatedReserveUSD: 500000},
				{PoolAddress: "PoolSurv1", Timestamp: t0, Open: 179, High: 182, Low: 178, Close: 181, VolumeUSD: 40000, EstimatedReserveUSD: 500000},
			},
		},
	}

	f, err := os.Create(seedFile)
	if err != nil {
		t.Fatal(err)
	}
	gw := gzip.NewWriter(f)
	if err := json.NewEncoder(gw).Encode(bundle); err != nil {
		t.Fatal(err)
	}
	_ = gw.Close()
	_ = f.Close()

	repo := NewRepository("", "tailguard", seedFile)
	ctx := context.Background()
	if err := repo.MigrateAndSeed(ctx); err != nil {
		t.Fatalf("MigrateAndSeed failed: %v", err)
	}

	pools, err := repo.ListPools(ctx, "all")
	if err != nil || len(pools) != 2 {
		t.Fatalf("expected 2 pools, got len=%d err=%v", len(pools), err)
	}

	series, err := repo.LoadCohortSeries(ctx, "all")
	if err != nil {
		t.Fatalf("LoadCohortSeries failed: %v", err)
	}
	s := series["PoolSurv1"]
	if len(s.Candles) != 2 || !s.Candles[0].Timestamp.Before(s.Candles[1].Timestamp) {
		t.Fatalf("expected chronologically sorted candles, got %+v", s.Candles)
	}
}
