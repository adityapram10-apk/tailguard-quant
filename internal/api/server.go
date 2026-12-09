package api

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"tailguard-quant/internal/cache"
	"tailguard-quant/internal/coingecko"
	"tailguard-quant/internal/config"
	"tailguard-quant/internal/quant"
	"tailguard-quant/internal/solana"
	"tailguard-quant/internal/store"
)

type Server struct {
	cfg       config.Config
	repo      store.Repository
	cache     cache.Store
	cg        *coingecko.Client
	inspector *solana.Inspector

	syncMu   sync.Mutex
	lastSync time.Time
}

func NewServer(cfg config.Config, repo store.Repository, c cache.Store, cg *coingecko.Client, insp *solana.Inspector) *Server {
	return &Server{
		cfg:       cfg,
		repo:      repo,
		cache:     c,
		cg:        cg,
		inspector: insp,
	}
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/v1/health", s.handleHealth)
	mux.HandleFunc("GET /api/v1/telemetry", s.handleTelemetry)
	mux.HandleFunc("GET /api/v1/pools", s.handlePools)
	mux.HandleFunc("POST /api/v1/backtest", s.handleBacktest)
	mux.HandleFunc("GET /api/v1/basis", s.handleBasis)
	mux.HandleFunc("GET /api/v1/trending", s.handleTrending)
	mux.HandleFunc("GET /api/v1/token/{mint}/intel", s.handleTokenIntel)
	mux.HandleFunc("GET /api/v1/wallet/{address}/risk", s.handleWalletRisk)
	mux.HandleFunc("POST /api/v1/sync", s.handleSync)
	mux.HandleFunc("POST /api/v1/solana/swap-tx", s.handleSwapTx)

	// Solana Actions / Blinks spec routes
	mux.HandleFunc("OPTIONS /actions.json", s.handleActionPreflight)
	mux.HandleFunc("GET /actions.json", s.handleActionsJSON)
	mux.HandleFunc("OPTIONS /api/actions/trade/{pool}", s.handleActionPreflight)
	mux.HandleFunc("GET /api/actions/trade/{pool}", s.handleActionGetTrade)
	mux.HandleFunc("POST /api/actions/trade/{pool}", s.handleActionPostTrade)

	return s.corsMiddleware(mux)
}

func (s *Server) corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := s.cfg.AllowedOrigin
		if origin == "" {
			origin = "*"
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Action-Version, X-Blockchain-Ids")
		w.Header().Set("Access-Control-Expose-Headers", "X-Action-Version, X-Blockchain-Ids")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if strings.HasPrefix(r.URL.Path, "/api/v1/telemetry") ||
			strings.HasPrefix(r.URL.Path, "/api/v1/wallet/") ||
			strings.HasPrefix(r.URL.Path, "/api/v1/solana/") {
			w.Header().Set("Cache-Control", "no-store")
		}
		if r.Method == http.MethodOptions && !strings.HasPrefix(r.URL.Path, "/api/actions/") && r.URL.Path != "/actions.json" {
			w.WriteHeader(http.StatusOK)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	counts, _ := s.repo.RowCounts(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"status":      "ok",
		"service":     "tailguard-quant",
		"mode":        s.cfg.Mode(),
		"attribution": "Data by CoinGecko API",
		"store":       counts,
		"timestamp":   time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleTelemetry(w http.ResponseWriter, r *http.Request) {
	counts, _ := s.repo.RowCounts(r.Context())
	var quota *coingecko.KeyUsage
	if s.cg != nil && s.cg.HasKey() {
		ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
		defer cancel()
		if q, err := s.cg.GetKeyUsage(ctx); err == nil {
			quota = q
		}
	}
	s.syncMu.Lock()
	ls := s.lastSync
	s.syncMu.Unlock()

	var cacheStats cache.CacheStats
	if s.cache != nil {
		cacheStats = s.cache.Stats()
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"config":      s.cfg.RedactedSummary(),
		"store":       counts,
		"cache":       cacheStats,
		"quota":       quota,
		"last_sync":   ls,
		"attribution": map[string]string{"text": "Data by CoinGecko API", "url": "https://www.coingecko.com/en/api"},
		"endpoints_used": []string{
			"GET /api/v3/onchain/pools/megafilter",
			"GET /api/v3/onchain/networks/solana/pools/{address}/ohlcv/hour?include_empty_intervals=true",
			"GET /api/v3/onchain/networks/solana/tokens/{address}/info",
			"GET /api/v3/onchain/networks/solana/tokens/{address}/top_holders",
			"GET /api/v3/onchain/networks/solana/tokens/{address}/top_traders",
			"GET /api/v3/onchain/networks/solana/tokens/{address}/trades",
			"GET /api/v3/coins/{id}/tickers",
			"GET /api/v3/onchain/wallets/{address}/pnl",
			"GET /api/v3/key",
		},
	})
}

func (s *Server) handlePools(w http.ResponseWriter, r *http.Request) {
	cohort := r.URL.Query().Get("cohort")
	pools, err := s.repo.ListPools(r.Context(), cohort)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	series, _ := s.repo.LoadCohortSeries(r.Context(), cohort)

	type poolWithSpark struct {
		coingecko.PoolRecord
		Change24hPct float64   `json:"change_24h_pct"`
		Sparkline    []float64 `json:"sparkline"`
	}

	enriched := make([]poolWithSpark, 0, len(pools))
	for _, p := range pools {
		item := poolWithSpark{PoolRecord: p}
		if ps, ok := series[p.PoolAddress]; ok && len(ps.Candles) >= 2 {
			cs := ps.Candles
			last := cs[len(cs)-1].Close
			idx24 := len(cs) - 25
			if idx24 < 0 {
				idx24 = 0
			}
			prev24 := cs[idx24].Close
			if prev24 > 0 && last > 0 {
				item.Change24hPct = math.Round(((last-prev24)/prev24)*10000) / 100
			}
			// Sample up to 24 evenly spaced close prices for 7d sparkline
			step := max(len(cs)/24, 1)
			spark := make([]float64, 0, 25)
			for i := 0; i < len(cs); i += step {
				spark = append(spark, cs[i].Close)
			}
			if len(spark) == 0 || spark[len(spark)-1] != last {
				spark = append(spark, last)
			}
			item.Sparkline = spark
		}
		enriched = append(enriched, item)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"count": len(enriched),
		"pools": enriched,
	})
}

func (s *Server) handleBacktest(w http.ResponseWriter, r *http.Request) {
	var req quant.BacktestRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid backtest request JSON")
		return
	}
	series, err := s.repo.LoadCohortSeries(r.Context(), req.Cohort)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	result := quant.RunBacktest(series, req)
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleBasis(w http.ResponseWriter, r *http.Request) {
	tradeUSD := 1000.0
	if raw := r.URL.Query().Get("trade_usd"); raw != "" {
		if v, err := strconv.ParseFloat(raw, 64); err == nil && v > 0 && v <= 1000000 {
			tradeUSD = v
		}
	}
	skipRPC := r.URL.Query().Get("skip_rpc") == "1"

	pools, err := s.repo.ListPools(r.Context(), "all")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}

	inputs := make([]quant.AssetVenueSnapshot, 0, len(pools))
	for _, p := range pools {
		if p.CoinGeckoCoinID == "" {
			continue
		}
		tks := s.repo.GetReferenceTickers(r.Context(), p.CoinGeckoCoinID)
		if len(tks) == 0 && s.cg != nil && s.cg.HasKey() && !skipRPC {
			ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
			if fetched, err := s.cg.FetchCoinTickers(ctx, p.CoinGeckoCoinID); err == nil && len(fetched) > 0 {
				tks = fetched
				_ = s.repo.UpsertReferenceTickers(r.Context(), p.CoinGeckoCoinID, fetched)
			}
			cancel()
		}
		if len(tks) == 0 {
			continue
		}
		// Fail-closed default: nothing is assumed safe until mainnet RPC says so.
		inputs = append(inputs, quant.AssetVenueSnapshot{
			Pool:                p,
			Tickers:             tks,
			MintAuthoritySafe:   false,
			FreezeAuthoritySafe: false,
			OnChainChecked:      false,
			OnChainRiskLevel:    solana.RiskUnverified,
		})
	}

	if !skipRPC && s.inspector != nil && len(inputs) > 0 {
		rpcCtx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		var wg sync.WaitGroup
		for idx := range inputs {
			mint := inputs[idx].Pool.BaseMint
			if !solana.ValidatePubkey(mint) {
				continue
			}
			wg.Add(1)
			go func(i int, m string) {
				defer wg.Done()
				if safety, err := s.inspector.CheckMintSafety(rpcCtx, m); err == nil {
					inputs[i].MintAuthoritySafe = safety.MintAuthoritySafe
					inputs[i].FreezeAuthoritySafe = safety.FreezeAuthoritySafe
					inputs[i].OnChainChecked = true
					inputs[i].OnChainRiskLevel = safety.RiskLevel
					inputs[i].RiskyExtensions = safety.RiskyExtensions
					inputs[i].RiskReasons = safety.RiskReasons
				}
			}(idx, mint)
		}
		wg.Wait()
		cancel()
	}

	opps := quant.ComputeBasisOpportunities(inputs, tradeUSD)
	writeJSON(w, http.StatusOK, map[string]any{
		"trade_size_usd": tradeUSD,
		"count":          len(opps),
		"opportunities":  opps,
		"attribution":    "Data by CoinGecko API",
	})
}

func (s *Server) handleTrending(w http.ResponseWriter, r *http.Request) {
	if s.cg == nil || !s.cg.HasKey() {
		writeJSON(w, http.StatusOK, map[string]any{
			"coins":      []coingecko.TrendingCoin{},
			"updated_at": time.Now().UTC().Format(time.RFC3339),
		})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	coins, err := s.cg.FetchTrending(ctx)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"coins":      []coingecko.TrendingCoin{},
			"updated_at": time.Now().UTC().Format(time.RFC3339),
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"coins":      coins,
		"updated_at": time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleTokenIntel(w http.ResponseWriter, r *http.Request) {
	mint := strings.TrimSpace(r.PathValue("mint"))
	if !solana.ValidatePubkey(mint) {
		writeErr(w, http.StatusBadRequest, "invalid Solana token mint address")
		return
	}

	pools, _ := s.repo.ListPools(r.Context(), "all")
	var matched coingecko.PoolRecord
	for _, p := range pools {
		if p.BaseMint == mint {
			matched = p
			break
		}
	}
	if matched.BaseMint == "" {
		matched.BaseMint = mint
		matched.BaseSymbol = "TOKEN"
		matched.Status = "active"
	}

	var (
		holders []coingecko.TokenHolder
		traders []coingecko.TopTrader
		trades  []coingecko.TokenTrade
		safety  solana.MintSafety
		rpcOK   bool
		wg      sync.WaitGroup
	)

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	if s.cg != nil && s.cg.HasKey() {
		wg.Add(3)
		go func() {
			defer wg.Done()
			if h, err := s.cg.FetchTopHolders(ctx, mint); err == nil {
				holders = h
			}
		}()
		go func() {
			defer wg.Done()
			if tr, err := s.cg.FetchTopTraders(ctx, mint); err == nil {
				traders = tr
			}
		}()
		go func() {
			defer wg.Done()
			if td, err := s.cg.FetchTokenTrades(ctx, mint); err == nil {
				trades = td
			}
		}()
	}

	if s.inspector != nil {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if sf, err := s.inspector.CheckMintSafety(ctx, mint); err == nil {
				safety = sf
				rpcOK = true
			}
		}()
	}
	wg.Wait()

	// Fail-closed: without a mainnet confirmation nothing is called safe.
	if !rpcOK {
		safety = solana.Unverified(mint)
	}
	mintSafe := safety.MintAuthoritySafe
	freezeSafe := safety.FreezeAuthoritySafe

	signal := quant.EvaluateTokenSignal(quant.SignalInput{
		Pool:                matched,
		Holders:             holders,
		Traders:             traders,
		Trades:              trades,
		MintAuthoritySafe:   mintSafe,
		FreezeAuthoritySafe: freezeSafe,
		OnChainChecked:      rpcOK,
		OnChainRiskLevel:    safety.RiskLevel,
		RiskReasons:         safety.RiskReasons,
	})

	writeJSON(w, http.StatusOK, map[string]any{
		"mint":            mint,
		"pool":            matched,
		"signal":          signal,
		"top_holders":     holders,
		"top_traders":     traders,
		"recent_trades":   trades,
		"on_chain_safety": safety,
		"attribution":     "Data by CoinGecko API",
	})
}

func (s *Server) handleWalletRisk(w http.ResponseWriter, r *http.Request) {
	addr := strings.TrimSpace(r.PathValue("address"))
	if !solana.ValidatePubkey(addr) {
		writeErr(w, http.StatusBadRequest, "invalid Solana wallet address (must be valid 32-byte base58)")
		return
	}
	if s.cg == nil || !s.cg.HasKey() {
		writeJSON(w, http.StatusOK, map[string]any{
			"address": addr,
			"mode":    "SEEDED_SNAPSHOT",
			"note":    "Configure COINGECKO_API_KEY in .env to fetch live /onchain/wallets/{address}/pnl data",
		})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	pnl, err := s.cg.FetchWalletPnL(ctx, addr)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, pnl)
}

func (s *Server) handleSync(w http.ResponseWriter, r *http.Request) {
	if s.cg == nil || !s.cg.HasKey() {
		writeErr(w, http.StatusPreconditionFailed, "COINGECKO_API_KEY not configured; running in SEEDED_SNAPSHOT mode")
		return
	}
	s.syncMu.Lock()
	if time.Since(s.lastSync) < 30*time.Second {
		s.syncMu.Unlock()
		writeErr(w, http.StatusTooManyRequests, "sync cooldown active (30s between live cohort refreshes)")
		return
	}
	s.lastSync = time.Now().UTC()
	s.syncMu.Unlock()

	ctx, cancel := context.WithTimeout(r.Context(), 35*time.Second)
	defer cancel()

	survivors, err := s.cg.FetchMegafilterPools(ctx, coingecko.MegafilterOpts{
		Networks: "solana", ReserveUSDMin: 150000, Volume24hMin: 100000, Sort: "h24_volume_usd_desc", Limit: 10, AssetClass: "major", Status: "active",
	})
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	distressed, err := s.cg.FetchMegafilterPools(ctx, coingecko.MegafilterOpts{
		Networks: "solana", ReserveUSDMin: 400, ReserveUSDMax: 15000, Volume24hMin: 1500, PoolAgeMinHrs: 48, Sort: "h24_price_change_percentage_asc", Limit: 10, AssetClass: "long_tail", Status: "distressed",
	})
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}

	canonicalCoinID := map[string]string{
		"wrapped-solana":                  "solana",
		"ethereum-wormhole":               "ethereum",
		"wrapped-btc-wormhole":            "bitcoin",
		"coinbase-wrapped-btc":            "bitcoin",
		"omnibridge-bridged-zcash-solana": "zcash",
	}

	all := append(survivors, distressed...)
	syncedCandles := 0
	for i := range all {
		p := &all[i]
		if info, err := s.cg.FetchTokenInfo(ctx, p.BaseMint); err == nil && info != nil {
			p.GTScore = info.GTScore
			p.CoinGeckoCoinID = info.CoingeckoID
			if canonical, ok := canonicalCoinID[p.CoinGeckoCoinID]; ok {
				p.CoinGeckoCoinID = canonical
			}
			if info.Symbol != "" {
				p.BaseSymbol = info.Symbol
			}
		}
		if cs, err := s.cg.FetchPoolOHLCV(ctx, p.PoolAddress, "hour", 1, 168); err == nil && len(cs) > 0 {
			lastClose := cs[len(cs)-1].Close
			for j := range cs {
				ratio := 1.0
				if lastClose > 0 && cs[j].Close > 0 {
					ratio = math.Sqrt(cs[j].Close / lastClose)
				}
				cs[j].EstimatedReserveUSD = p.ReserveUSD * ratio
			}
			_ = s.repo.UpsertCandles(ctx, p.PoolAddress, cs)
			syncedCandles += len(cs)
		}
		if p.CoinGeckoCoinID != "" {
			if tks, err := s.cg.FetchCoinTickers(ctx, p.CoinGeckoCoinID); err == nil && len(tks) > 0 {
				_ = s.repo.UpsertReferenceTickers(ctx, p.CoinGeckoCoinID, tks)
			}
		}
	}
	_ = s.repo.UpsertPools(ctx, all)
	counts, _ := s.repo.RowCounts(ctx)

	writeJSON(w, http.StatusOK, map[string]any{
		"synced_pools":   len(all),
		"synced_candles": syncedCandles,
		"store":          counts,
		"synced_at":      time.Now().UTC().Format(time.RFC3339),
	})
}

func (s *Server) handleSwapTx(w http.ResponseWriter, r *http.Request) {
	var body struct {
		UserPublicKey   string `json:"user_public_key"`
		InputMint       string `json:"input_mint"`
		OutputMint      string `json:"output_mint"`
		AmountBaseUnits uint64 `json:"amount_base_units"`
		SlippageBps     int    `json:"slippage_bps"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid swap-tx request")
		return
	}
	if !solana.ValidatePubkey(body.UserPublicKey) {
		writeErr(w, http.StatusBadRequest, "invalid user_public_key")
		return
	}
	if body.InputMint == "" {
		body.InputMint = solana.USDCMainnetMint
	}
	if body.AmountBaseUnits == 0 {
		body.AmountBaseUnits = 50_000_000 // $50 USDC (6 decimals)
	}
	if body.SlippageBps <= 0 {
		body.SlippageBps = 50
	}

	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	qt, err := s.inspector.GetJupiterQuote(ctx, body.InputMint, body.OutputMint, body.AmountBaseUnits, body.SlippageBps)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("jupiter quote error: %v", err))
		return
	}
	txBase64, err := s.inspector.BuildSwapTransaction(ctx, body.UserPublicKey, qt)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("jupiter swap error: %v", err))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"swap_transaction": txBase64,
		"quote":            qt,
	})
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}
