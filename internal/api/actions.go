package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"tailguard-quant/internal/solana"
)

func setSolanaActionHeaders(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET,POST,PUT,OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids")
	w.Header().Set("Access-Control-Expose-Headers", "X-Action-Version, X-Blockchain-Ids")
	w.Header().Set("X-Action-Version", "2.1.3")
	w.Header().Set("X-Blockchain-Ids", solana.MainnetChainID)
}

func (s *Server) handleActionPreflight(w http.ResponseWriter, _ *http.Request) {
	setSolanaActionHeaders(w)
	w.WriteHeader(http.StatusOK)
}

func (s *Server) handleActionsJSON(w http.ResponseWriter, _ *http.Request) {
	setSolanaActionHeaders(w)
	writeJSON(w, http.StatusOK, map[string]any{
		"rules": []map[string]string{
			{"pathPattern": "/trade/*", "apiPath": "/api/actions/trade/*"},
			{"pathPattern": "/api/actions/trade/*", "apiPath": "/api/actions/trade/*"},
		},
	})
}

func (s *Server) handleActionGetTrade(w http.ResponseWriter, r *http.Request) {
	setSolanaActionHeaders(w)
	poolAddr := strings.TrimSpace(r.PathValue("pool"))
	pools, _ := s.repo.ListPools(r.Context(), "all")

	symbol := "SOL"
	price := 0.0
	reserve := 0.0
	for _, p := range pools {
		if p.PoolAddress == poolAddr {
			symbol = p.BaseSymbol
			price = p.PriceUSD
			reserve = p.ReserveUSD
			break
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"type":        "action",
		"icon":        "https://static.coingecko.com/s/coingecko-logo-8903d34ce19ca4be1c81f0db30e924154750d208683fad7ae6f2ce06c76d0a56.png",
		"title":       fmt.Sprintf("TailGuard Quant — Basis Swap %s", symbol),
		"description": fmt.Sprintf("Non-custodial Jupiter v6 Solana swap for %s (DEX Price: $%.4f | Reserve: $%.0f). Data by CoinGecko API.", symbol, price, reserve),
		"label":       "Swap via Jupiter",
		"links": map[string]any{
			"actions": []map[string]any{
				{"label": "Swap $50 USDC", "href": fmt.Sprintf("/api/actions/trade/%s?amount=50", poolAddr)},
				{"label": "Swap $250 USDC", "href": fmt.Sprintf("/api/actions/trade/%s?amount=250", poolAddr)},
				{"label": "Swap $1,000 USDC", "href": fmt.Sprintf("/api/actions/trade/%s?amount=1000", poolAddr)},
			},
		},
	})
}

func (s *Server) handleActionPostTrade(w http.ResponseWriter, r *http.Request) {
	setSolanaActionHeaders(w)
	poolAddr := strings.TrimSpace(r.PathValue("pool"))

	var body struct {
		Account string `json:"account"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "invalid JSON body")
		return
	}
	if !solana.ValidatePubkey(body.Account) {
		writeErr(w, http.StatusBadRequest, "invalid Solana account pubkey")
		return
	}

	amountUSD := 50.0
	if raw := r.URL.Query().Get("amount"); raw != "" {
		if v, err := strconv.ParseFloat(raw, 64); err == nil && v >= 1 && v <= 50000 {
			amountUSD = v
		}
	}

	outMint := solana.WSOLMainnetMint
	pools, _ := s.repo.ListPools(r.Context(), "all")
	for _, p := range pools {
		if p.PoolAddress == poolAddr && solana.ValidatePubkey(p.BaseMint) {
			outMint = p.BaseMint
			break
		}
	}
	if outMint == solana.USDCMainnetMint {
		outMint = solana.WSOLMainnetMint
	}

	amountBaseUnits := uint64(amountUSD * 1_000_000) // USDC has 6 decimals
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()

	qt, err := s.inspector.GetJupiterQuote(ctx, solana.USDCMainnetMint, outMint, amountBaseUnits, 50)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("failed to fetch Jupiter quote: %v", err))
		return
	}
	txBase64, err := s.inspector.BuildSwapTransaction(ctx, body.Account, qt)
	if err != nil {
		writeErr(w, http.StatusBadGateway, fmt.Sprintf("failed to build Solana swap tx: %v", err))
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"type":        "transaction",
		"transaction": txBase64,
		"message":     fmt.Sprintf("TailGuard Quant: Swap $%.0f USDC via Jupiter v6 (Data by CoinGecko API)", amountUSD),
	})
}
