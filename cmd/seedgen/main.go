package main

import (
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"os"
	"path/filepath"
	"time"

	"tailguard-quant/internal/cache"
	"tailguard-quant/internal/coingecko"
	"tailguard-quant/internal/config"
	"tailguard-quant/internal/store"
)

func main() {
	cfg := config.Load()
	if !coingecko.NewClient(cfg, nil, nil).HasKey() {
		log.Fatal("COINGECKO_API_KEY is required in .env to harvest real market seed")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()

	client := coingecko.NewClient(cfg, cache.NewStore(""), nil)

	// 1. Healthy surviving Solana pools (high reserve & volume)
	survivors, err := client.FetchMegafilterPools(ctx, coingecko.MegafilterOpts{
		Networks:      "solana",
		ReserveUSDMin: 150000,
		Volume24hMin:  100000,
		Sort:          "h24_volume_usd_desc",
		Limit:         14,
		AssetClass:    "major",
		Status:        "active",
	})
	if err != nil {
		log.Fatalf("fetch survivors: %v", err)
	}

	// 2. Distressed / collapsed long-tail Solana pools (age >= 48h, low remaining reserve, sharp drawdown)
	distressed, err := client.FetchMegafilterPools(ctx, coingecko.MegafilterOpts{
		Networks:      "solana",
		ReserveUSDMin: 400,
		ReserveUSDMax: 15000,
		Volume24hMin:  1500,
		PoolAgeMinHrs: 48,
		Sort:          "h24_price_change_percentage_asc",
		Limit:         14,
		AssetClass:    "long_tail",
		Status:        "distressed",
	})
	if err != nil {
		log.Fatalf("fetch distressed: %v", err)
	}

	// 3. Tokenized Stocks, ETFs & Gold RWAs on Solana (xStocks + Gold)
	rwaQueries := []string{"TSLAx", "NVDAx", "AAPLx", "SPYx", "XAUT", "PAXG"}
	rwaPools := make([]coingecko.PoolRecord, 0, len(rwaQueries))
	for _, rq := range rwaQueries {
		if found, err := client.SearchSolanaPools(ctx, rq, "tokenized_rwa"); err == nil && len(found) > 0 {
			rwaPools = append(rwaPools, found[0])
		}
	}

	// Canonical CEX coin IDs for wrapped/bridged Solana assets so cross-venue basis compares against deep global CEX VWAP.
	canonicalCoinID := map[string]string{
		"wrapped-solana":                  "solana",
		"ethereum-wormhole":               "ethereum",
		"wrapped-btc-wormhole":            "bitcoin",
		"coinbase-wrapped-btc":            "bitcoin",
		"omnibridge-bridged-zcash-solana": "zcash",
	}

	combined := make([]coingecko.PoolRecord, 0, len(survivors)+len(distressed)+len(rwaPools))
	combined = append(combined, rwaPools...)
	combined = append(combined, survivors...)
	combined = append(combined, distressed...)

	allPools := make([]coingecko.PoolRecord, 0, len(combined))
	seen := make(map[string]bool)
	for _, p := range combined {
		if seen[p.PoolAddress] {
			continue
		}
		seen[p.PoolAddress] = true

		if info, err := client.FetchTokenInfo(ctx, p.BaseMint); err == nil && info != nil {
			p.GTScore = info.GTScore
			p.CoinGeckoCoinID = info.CoingeckoID
			if canonical, ok := canonicalCoinID[p.CoinGeckoCoinID]; ok {
				p.CoinGeckoCoinID = canonical
			}
			if info.Symbol != "" {
				p.BaseSymbol = info.Symbol
			}
		}
		allPools = append(allPools, p)
	}

	candles := make(map[string][]coingecko.Candle)
	refTickers := make(map[string][]coingecko.VenueTicker)

	for i := range allPools {
		p := &allPools[i]
		cs, err := client.FetchPoolOHLCV(ctx, p.PoolAddress, "hour", 1, 168)
		if err != nil || len(cs) < 12 {
			continue
		}
		// Estimate historical reserve trajectory relative to price & current reserve
		lastClose := cs[len(cs)-1].Close
		maxPrice := lastClose
		for _, c := range cs {
			if c.High > maxPrice {
				maxPrice = c.High
			}
		}
		for j := range cs {
			ratio := 1.0
			if lastClose > 0 && cs[j].Close > 0 {
				ratio = math.Sqrt(cs[j].Close / lastClose)
			}
			estRes := p.ReserveUSD * ratio
			if estRes < 0 || math.IsNaN(estRes) || math.IsInf(estRes, 0) {
				estRes = p.ReserveUSD
			}
			cs[j].EstimatedReserveUSD = estRes
			if estRes > p.PeakReserveUSD {
				p.PeakReserveUSD = estRes
			}
		}
		// Reclassify genuinely collapsed pools (>75% drawdown from peak or reserve < $2500)
		if p.AssetClass == "long_tail" && (p.ReserveUSD < 2500 || (maxPrice > 0 && lastClose/maxPrice < 0.35)) {
			p.Status = "dead"
		}
		candles[p.PoolAddress] = cs

		if p.CoinGeckoCoinID != "" && len(refTickers[p.CoinGeckoCoinID]) == 0 {
			if tks, err := client.FetchCoinTickers(ctx, p.CoinGeckoCoinID); err == nil && len(tks) > 0 {
				if len(tks) > 20 {
					tks = tks[:20]
				}
				refTickers[p.CoinGeckoCoinID] = tks
			}
		}
	}

	bundle := store.SeedBundle{
		GeneratedAt:      time.Now().UTC(),
		Source:           "CoinGecko Analyst Pro API (real Solana pools, OHLCV, and cross-venue tickers)",
		Pools:            allPools,
		Candles:          candles,
		ReferenceTickers: refTickers,
	}

	outPath := "db/seed/solana_longtail_seed.json.gz"
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		log.Fatal(err)
	}
	f, err := os.Create(outPath)
	if err != nil {
		log.Fatal(err)
	}
	gw := gzip.NewWriter(f)
	if err := json.NewEncoder(gw).Encode(bundle); err != nil {
		log.Fatal(err)
	}
	_ = gw.Close()
	_ = f.Close()

	fmt.Printf("Harvested %d real Solana pools, %d OHLCV series, %d reference ticker books -> %s\n",
		len(allPools), len(candles), len(refTickers), outPath)
}
