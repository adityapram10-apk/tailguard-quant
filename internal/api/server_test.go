package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"tailguard-quant/internal/cache"
	"tailguard-quant/internal/coingecko"
	"tailguard-quant/internal/config"
	"tailguard-quant/internal/solana"
	"tailguard-quant/internal/store"
)

func newTestServer(t *testing.T, apiKey string) *Server {
	t.Helper()
	cfg := config.Config{
		Port:             "8080",
		CoinGeckoAPIKey:  apiKey,
		CoinGeckoBaseURL: "https://example.invalid",
		AllowedOrigin:    "*",
	}
	c := cache.NewStore("")
	repo := store.NewRepository("", "tailguard", "")
	ctx := context.Background()
	t0 := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)

	_ = repo.UpsertPools(ctx, []coingecko.PoolRecord{
		{
			PoolAddress:     "PoolSol1",
			DexID:           "raydium",
			BaseMint:        solana.WSOLMainnetMint,
			BaseSymbol:      "SOL",
			CoinGeckoCoinID: "wrapped-solana",
			AssetClass:      "major",
			PriceUSD:        140.0,
			ReserveUSD:      500000,
			PeakReserveUSD:  500000,
			Volume24hUSD:    2000000,
			Status:          "active",
			GTScore:         90,
		},
		{
			PoolAddress:    "PoolRug1",
			DexID:          "raydium",
			BaseMint:       "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
			BaseSymbol:     "RUGX",
			AssetClass:     "long_tail",
			PriceUSD:       0.02,
			ReserveUSD:     500,
			PeakReserveUSD: 80000,
			Volume24hUSD:   50,
			Status:         "dead",
			GTScore:        42,
		},
	})
	_ = repo.UpsertCandles(ctx, "PoolSol1", []coingecko.Candle{
		{PoolAddress: "PoolSol1", Timestamp: t0, Open: 130, High: 135, Low: 129, Close: 132, VolumeUSD: 50000, EstimatedReserveUSD: 450000},
		{PoolAddress: "PoolSol1", Timestamp: t0.Add(time.Hour), Open: 132, High: 141, Low: 131, Close: 140, VolumeUSD: 80000, EstimatedReserveUSD: 500000},
		{PoolAddress: "PoolSol1", Timestamp: t0.Add(2 * time.Hour), Open: 140, High: 148, Low: 139, Close: 146, VolumeUSD: 90000, EstimatedReserveUSD: 520000},
	})
	_ = repo.UpsertCandles(ctx, "PoolRug1", []coingecko.Candle{
		{PoolAddress: "PoolRug1", Timestamp: t0, Open: 1.0, High: 1.05, Low: 0.98, Close: 1.0, VolumeUSD: 25000, EstimatedReserveUSD: 80000},
		{PoolAddress: "PoolRug1", Timestamp: t0.Add(time.Hour), Open: 1.0, High: 1.15, Low: 0.99, Close: 1.12, VolumeUSD: 40000, EstimatedReserveUSD: 85000},
		{PoolAddress: "PoolRug1", Timestamp: t0.Add(2 * time.Hour), Open: 1.12, High: 1.12, Low: 0.02, Close: 0.02, VolumeUSD: 0, EstimatedReserveUSD: 500},
	})
	_ = repo.UpsertReferenceTickers(ctx, "wrapped-solana", []coingecko.VenueTicker{
		{MarketName: "Binance", Base: "SOL", Target: "USDT", LastUSD: 142.5, VolumeUSD: 5000000, TrustScore: "green"},
	})

	cg := coingecko.NewClient(cfg, c, nil)
	insp := solana.NewInspector("https://example.invalid", "https://example.invalid", c, nil)
	return NewServer(cfg, repo, c, cg, insp)
}

func TestActionsHandler_CORSPreflightAndInvalidPubkey(t *testing.T) {
	srv := newTestServer(t, "")
	h := srv.Handler()

	// 1. OPTIONS preflight must include Solana Actions headers
	optReq := httptest.NewRequest(http.MethodOptions, "/api/actions/trade/PoolSol1", nil)
	optRec := httptest.NewRecorder()
	h.ServeHTTP(optRec, optReq)
	if optRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on OPTIONS, got %d", optRec.Code)
	}
	if optRec.Header().Get("Access-Control-Allow-Origin") != "*" ||
		optRec.Header().Get("X-Action-Version") == "" ||
		optRec.Header().Get("X-Blockchain-Ids") != solana.MainnetChainID {
		t.Fatalf("missing required Solana Action headers: %+v", optRec.Header())
	}

	// 2. GET metadata
	getReq := httptest.NewRequest(http.MethodGet, "/api/actions/trade/PoolSol1", nil)
	getRec := httptest.NewRecorder()
	h.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on GET action, got %d body=%s", getRec.Code, getRec.Body.String())
	}
	if !strings.Contains(getRec.Body.String(), "TailGuard") {
		t.Fatalf("expected TailGuard action metadata, got %s", getRec.Body.String())
	}

	// 3. POST with invalid pubkey must return 400
	postReq := httptest.NewRequest(http.MethodPost, "/api/actions/trade/PoolSol1?amount=50", bytes.NewBufferString(`{"account":"not-a-pubkey"}`))
	postRec := httptest.NewRecorder()
	h.ServeHTTP(postRec, postReq)
	if postRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on invalid pubkey, got %d body=%s", postRec.Code, postRec.Body.String())
	}
}

func TestTelemetryHandler_NeverExposesAPIKey(t *testing.T) {
	secret := "CG-SUPER-SECRET-TEST-98765"
	srv := newTestServer(t, secret)
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/telemetry", nil)
	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on /api/v1/telemetry, got %d", rec.Code)
	}
	if strings.Contains(rec.Body.String(), secret) {
		t.Fatalf("telemetry endpoint leaked API key!")
	}
	if rec.Header().Get("X-Content-Type-Options") != "nosniff" ||
		rec.Header().Get("X-Frame-Options") != "DENY" ||
		rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("missing required OWASP security headers on telemetry: %+v", rec.Header())
	}
}

func TestBacktestAndBasisEndpoints_EndToEnd(t *testing.T) {
	srv := newTestServer(t, "")
	h := srv.Handler()

	// Backtest endpoint
	btReq := httptest.NewRequest(http.MethodPost, "/api/v1/backtest", bytes.NewBufferString(`{"strategy":"momentum_breakout","cohort":"all","trade_size_usd":2500,"entry_return_pct":3.0,"hold_hours":2}`))
	btRec := httptest.NewRecorder()
	h.ServeHTTP(btRec, btReq)
	if btRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on /api/v1/backtest, got %d body=%s", btRec.Code, btRec.Body.String())
	}
	var btOut map[string]any
	if err := json.Unmarshal(btRec.Body.Bytes(), &btOut); err != nil {
		t.Fatalf("invalid backtest JSON: %v", err)
	}
	if _, ok := btOut["true_survivorship_free"]; !ok {
		t.Fatalf("missing true_survivorship_free in response")
	}

	// Basis endpoint
	basisReq := httptest.NewRequest(http.MethodGet, "/api/v1/basis?trade_usd=1000&skip_rpc=1", nil)
	basisRec := httptest.NewRecorder()
	h.ServeHTTP(basisRec, basisReq)
	if basisRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on /api/v1/basis, got %d body=%s", basisRec.Code, basisRec.Body.String())
	}
	if !strings.Contains(basisRec.Body.String(), `"symbol":"SOL"`) {
		t.Fatalf("expected SOL opportunity in basis response, got %s", basisRec.Body.String())
	}
}
