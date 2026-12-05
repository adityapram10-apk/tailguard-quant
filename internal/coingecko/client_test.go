package coingecko

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"tailguard-quant/internal/cache"
	"tailguard-quant/internal/config"
)

func TestClient_MegafilterAndOHLCVParsing(t *testing.T) {
	var megafilterCalls atomic.Int32
	var gotIncludeEmpty bool

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-cg-pro-api-key") != "CG-TEST-VALID" {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.HasPrefix(r.URL.Path, "/onchain/pools/megafilter"):
			megafilterCalls.Add(1)
			_, _ = w.Write([]byte(`{
				"data": [{
					"id": "solana_PoolAddr111",
					"attributes": {
						"address": "PoolAddr111",
						"name": "BONK / SOL",
						"base_token_price_usd": "0.0000315",
						"reserve_in_usd": "125000.5",
						"volume_usd": {"h24": "450000.25"},
						"pool_created_at": "2026-11-20T12:00:00Z"
					},
					"relationships": {
						"dex": {"data": {"id": "raydium"}},
						"base_token": {"data": {"id": "solana_DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"}},
						"quote_token": {"data": {"id": "solana_So11111111111111111111111111111111111111112"}}
					}
				}]
			}`))
		case strings.Contains(r.URL.Path, "/ohlcv/hour"):
			gotIncludeEmpty = r.URL.Query().Get("include_empty_intervals") == "true"
			_, _ = w.Write([]byte(`{
				"data": {
					"attributes": {
						"ohlcv_list": [
							[1764800000, 0.000030, 0.000035, 0.000029, 0.000034, 12000.5],
							[1764803600, 0.000034, 0.000034, 0.000034, 0.000034, 0]
						]
					}
				}
			}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	cfg := config.Config{
		CoinGeckoAPIKey:  "CG-TEST-VALID",
		CoinGeckoBaseURL: srv.URL,
	}
	c := NewClient(cfg, cache.NewStore(""), srv.Client())

	pools, err := c.FetchMegafilterPools(context.Background(), MegafilterOpts{
		Networks:      "solana",
		ReserveUSDMin: 50000,
		Limit:         10,
	})
	if err != nil {
		t.Fatalf("FetchMegafilterPools failed: %v", err)
	}
	if len(pools) != 1 || pools[0].PoolAddress != "PoolAddr111" || pools[0].DexID != "raydium" {
		t.Fatalf("unexpected parsed pools: %+v", pools)
	}

	// Second call must hit cache, not upstream server.
	if _, err := c.FetchMegafilterPools(context.Background(), MegafilterOpts{
		Networks:      "solana",
		ReserveUSDMin: 50000,
		Limit:         10,
	}); err != nil {
		t.Fatalf("second FetchMegafilterPools failed: %v", err)
	}
	if megafilterCalls.Load() != 1 {
		t.Fatalf("expected 1 upstream call due to cache hit, got %d", megafilterCalls.Load())
	}

	candles, err := c.FetchPoolOHLCV(context.Background(), "PoolAddr111", "hour", 1, 24)
	if err != nil {
		t.Fatalf("FetchPoolOHLCV failed: %v", err)
	}
	if !gotIncludeEmpty {
		t.Fatalf("expected include_empty_intervals=true on OHLCV request")
	}
	if len(candles) != 2 || candles[1].VolumeUSD != 0 {
		t.Fatalf("expected 2 candles preserving zero-volume interval, got %+v", candles)
	}
}

func TestClient_MissingKeyAndRedactedErrors(t *testing.T) {
	cEmpty := NewClient(config.Config{CoinGeckoBaseURL: "https://example.invalid"}, cache.NewStore(""), nil)
	if _, err := cEmpty.GetKeyUsage(context.Background()); !errors.Is(err, ErrNoAPIKey) {
		t.Fatalf("expected ErrNoAPIKey, got %v", err)
	}

	secret := "CG-DO-NOT-LEAK-99999"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = w.Write([]byte(`{"error":"rate limit for ` + secret + `"}`))
	}))
	defer srv.Close()

	c := NewClient(config.Config{CoinGeckoAPIKey: secret, CoinGeckoBaseURL: srv.URL}, cache.NewStore(""), srv.Client())
	_, err := c.GetKeyUsage(context.Background())
	if err == nil {
		t.Fatalf("expected error on 429")
	}
	if strings.Contains(err.Error(), secret) {
		t.Fatalf("API key leaked inside error string: %v", err)
	}
}
