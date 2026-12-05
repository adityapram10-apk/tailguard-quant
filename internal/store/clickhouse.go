package store

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	"tailguard-quant/internal/coingecko"
)

type PoolSeries struct {
	Pool    coingecko.PoolRecord `json:"pool"`
	Candles []coingecko.Candle   `json:"candles"`
}

type TableCounts struct {
	Backend      string `json:"backend"`
	PoolsCount   int    `json:"pools_count"`
	CandlesCount int    `json:"candles_count"`
	ActivePools  int    `json:"active_pools"`
	DeadPools    int    `json:"dead_pools"`
	RWAPools     int    `json:"rwa_pools"`
}

type SeedBundle struct {
	GeneratedAt      time.Time                             `json:"generated_at"`
	Source           string                                `json:"source"`
	Pools            []coingecko.PoolRecord                `json:"pools"`
	Candles          map[string][]coingecko.Candle         `json:"candles"`
	ReferenceTickers map[string][]coingecko.VenueTicker    `json:"reference_tickers,omitempty"`
}

type Repository interface {
	MigrateAndSeed(ctx context.Context) error
	UpsertPools(ctx context.Context, pools []coingecko.PoolRecord) error
	UpsertCandles(ctx context.Context, poolAddr string, candles []coingecko.Candle) error
	UpsertReferenceTickers(ctx context.Context, coinID string, tickers []coingecko.VenueTicker) error
	ListPools(ctx context.Context, cohort string) ([]coingecko.PoolRecord, error)
	LoadCohortSeries(ctx context.Context, cohort string) (map[string]PoolSeries, error)
	GetReferenceTickers(ctx context.Context, coinID string) []coingecko.VenueTicker
	RowCounts(ctx context.Context) (TableCounts, error)
}

type repo struct {
	chURL      string
	chDB       string
	seedPath   string
	httpClient *http.Client

	mu       sync.RWMutex
	chOnline bool
	pools    map[string]coingecko.PoolRecord
	candles  map[string][]coingecko.Candle
	tickers  map[string][]coingecko.VenueTicker
}

func NewRepository(clickhouseHTTPURL, dbName, seedPath string) Repository {
	if dbName == "" {
		dbName = "tailguard"
	}
	return &repo{
		chURL:      strings.TrimRight(strings.TrimSpace(clickhouseHTTPURL), "/"),
		chDB:       dbName,
		seedPath:   seedPath,
		httpClient: &http.Client{Timeout: 8 * time.Second},
		pools:      make(map[string]coingecko.PoolRecord),
		candles:    make(map[string][]coingecko.Candle),
		tickers:    make(map[string][]coingecko.VenueTicker),
	}
}

func (r *repo) MigrateAndSeed(ctx context.Context) error {
	if r.chURL != "" {
		if err := r.pingClickHouse(ctx); err == nil {
			if err := r.runMigrations(ctx); err == nil {
				r.mu.Lock()
				r.chOnline = true
				r.mu.Unlock()
			}
		}
	}

	if r.seedPath == "" {
		return nil
	}
	bundle, err := loadSeedFile(r.seedPath)
	if err != nil {
		return fmt.Errorf("load seed %s: %w", r.seedPath, err)
	}
	if err := r.UpsertPools(ctx, bundle.Pools); err != nil {
		return err
	}
	for poolAddr, cs := range bundle.Candles {
		if err := r.UpsertCandles(ctx, poolAddr, cs); err != nil {
			return err
		}
	}
	for coinID, tks := range bundle.ReferenceTickers {
		_ = r.UpsertReferenceTickers(ctx, coinID, tks)
	}
	return nil
}

func (r *repo) pingClickHouse(ctx context.Context) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, r.chURL+"/ping", nil)
	if err != nil {
		return err
	}
	resp, err := r.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("clickhouse ping HTTP %d", resp.StatusCode)
	}
	return nil
}

func (r *repo) runMigrations(ctx context.Context) error {
	sqlBytes, err := os.ReadFile("db/migrations/001_init.sql")
	if err != nil {
		return err
	}
	stmts := strings.Split(string(sqlBytes), ";")
	for _, stmt := range stmts {
		stmt = strings.TrimSpace(stmt)
		if stmt == "" {
			continue
		}
		if err := r.execCH(ctx, stmt, nil); err != nil {
			return err
		}
	}
	return nil
}

func (r *repo) execCH(ctx context.Context, query string, body []byte) error {
	endpoint := r.chURL + "/?query=" + url.QueryEscape(query)
	var reader io.Reader
	if body != nil {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, reader)
	if err != nil {
		return err
	}
	resp, err := r.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("clickhouse HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(msg)))
	}
	return nil
}

func (r *repo) UpsertPools(ctx context.Context, pools []coingecko.PoolRecord) error {
	if len(pools) == 0 {
		return nil
	}
	r.mu.Lock()
	chOn := r.chOnline
	for _, p := range pools {
		if p.UpdatedAt.IsZero() {
			p.UpdatedAt = time.Now().UTC()
		}
		if p.PeakReserveUSD < p.ReserveUSD {
			p.PeakReserveUSD = p.ReserveUSD
		}
		r.pools[p.PoolAddress] = p
	}
	r.mu.Unlock()

	if chOn {
		var buf bytes.Buffer
		enc := json.NewEncoder(&buf)
		for _, p := range pools {
			row := map[string]any{
				"pool_address":      p.PoolAddress,
				"dex_id":            p.DexID,
				"base_mint":         p.BaseMint,
				"quote_mint":        p.QuoteMint,
				"base_symbol":       p.BaseSymbol,
				"pool_name":         p.PoolName,
				"coingecko_coin_id": p.CoinGeckoCoinID,
				"asset_class":       p.AssetClass,
				"pool_created_at":   p.PoolCreatedAt.UTC().Format("2006-01-02 15:04:05"),
				"price_usd":         p.PriceUSD,
				"reserve_usd":       p.ReserveUSD,
				"peak_reserve_usd":  p.PeakReserveUSD,
				"volume_24h_usd":    p.Volume24hUSD,
				"status":            p.Status,
				"gt_score":          p.GTScore,
				"updated_at":        p.UpdatedAt.UTC().Format("2006-01-02 15:04:05"),
			}
			_ = enc.Encode(row)
		}
		_ = r.execCH(ctx, fmt.Sprintf("INSERT INTO %s.pools_catalog FORMAT JSONEachRow", r.chDB), buf.Bytes())
	}
	return nil
}

func (r *repo) UpsertCandles(ctx context.Context, poolAddr string, candles []coingecko.Candle) error {
	if len(candles) == 0 {
		return nil
	}
	cp := make([]coingecko.Candle, len(candles))
	copy(cp, candles)
	sort.Slice(cp, func(i, j int) bool {
		return cp[i].Timestamp.Before(cp[j].Timestamp)
	})

	r.mu.Lock()
	chOn := r.chOnline
	r.candles[poolAddr] = cp
	r.mu.Unlock()

	if chOn {
		var buf bytes.Buffer
		enc := json.NewEncoder(&buf)
		for _, c := range cp {
			row := map[string]any{
				"pool_address":          poolAddr,
				"ts":                    c.Timestamp.UTC().Format("2006-01-02 15:04:05"),
				"open":                  c.Open,
				"high":                  c.High,
				"low":                   c.Low,
				"close":                 c.Close,
				"volume_usd":            c.VolumeUSD,
				"estimated_reserve_usd": c.EstimatedReserveUSD,
			}
			_ = enc.Encode(row)
		}
		_ = r.execCH(ctx, fmt.Sprintf("INSERT INTO %s.pool_ohlcv FORMAT JSONEachRow", r.chDB), buf.Bytes())
	}
	return nil
}

func (r *repo) UpsertReferenceTickers(_ context.Context, coinID string, tickers []coingecko.VenueTicker) error {
	if coinID == "" || len(tickers) == 0 {
		return nil
	}
	cp := make([]coingecko.VenueTicker, len(tickers))
	copy(cp, tickers)
	r.mu.Lock()
	r.tickers[coinID] = cp
	r.mu.Unlock()
	return nil
}

func (r *repo) GetReferenceTickers(_ context.Context, coinID string) []coingecko.VenueTicker {
	r.mu.RLock()
	defer r.mu.RUnlock()
	tks := r.tickers[coinID]
	cp := make([]coingecko.VenueTicker, len(tks))
	copy(cp, tks)
	return cp
}

func (r *repo) ListPools(_ context.Context, cohort string) ([]coingecko.PoolRecord, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]coingecko.PoolRecord, 0, len(r.pools))
	for _, p := range r.pools {
		if matchesCohort(p, cohort) {
			out = append(out, p)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].Volume24hUSD > out[j].Volume24hUSD
	})
	return out, nil
}

func (r *repo) LoadCohortSeries(_ context.Context, cohort string) (map[string]PoolSeries, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make(map[string]PoolSeries)
	for addr, p := range r.pools {
		if !matchesCohort(p, cohort) {
			continue
		}
		cs := r.candles[addr]
		if len(cs) == 0 {
			continue
		}
		cp := make([]coingecko.Candle, len(cs))
		copy(cp, cs)
		out[addr] = PoolSeries{Pool: p, Candles: cp}
	}
	return out, nil
}

func (r *repo) RowCounts(_ context.Context) (TableCounts, error) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	var c TableCounts
	if r.chOnline {
		c.Backend = "clickhouse"
	} else {
		c.Backend = "memory-mirror"
	}
	c.PoolsCount = len(r.pools)
	for _, p := range r.pools {
		if p.Status == "active" {
			c.ActivePools++
		} else {
			c.DeadPools++
		}
		if p.AssetClass == "tokenized_rwa" {
			c.RWAPools++
		}
	}
	for _, cs := range r.candles {
		c.CandlesCount += len(cs)
	}
	return c, nil
}

func matchesCohort(p coingecko.PoolRecord, cohort string) bool {
	switch strings.ToLower(strings.TrimSpace(cohort)) {
	case "", "all", "full_solana_cohort":
		return true
	case "long_tail", "long_tail_new":
		return p.AssetClass == "long_tail"
	case "tokenized_rwa", "rwa":
		return p.AssetClass == "tokenized_rwa"
	case "major":
		return p.AssetClass == "major"
	default:
		return true
	}
}

func loadSeedFile(path string) (*SeedBundle, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	gr, err := gzip.NewReader(f)
	if err != nil {
		return nil, err
	}
	defer gr.Close()

	var bundle SeedBundle
	if err := json.NewDecoder(gr).Decode(&bundle); err != nil {
		return nil, err
	}
	return &bundle, nil
}
