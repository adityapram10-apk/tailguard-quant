package coingecko

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"tailguard-quant/internal/cache"
	"tailguard-quant/internal/config"
)

var ErrNoAPIKey = errors.New("coingecko API key not configured")

type Client struct {
	apiKey     string
	baseURL    string
	cache      cache.Store
	httpClient *http.Client

	rateMu   sync.Mutex
	nextSlot time.Time
	interval time.Duration
}

func NewClient(cfg config.Config, c cache.Store, httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 15 * time.Second}
	}
	return &Client{
		apiKey:     strings.TrimSpace(cfg.CoinGeckoAPIKey),
		baseURL:    strings.TrimRight(cfg.CoinGeckoBaseURL, "/"),
		cache:      c,
		httpClient: httpClient,
		interval:   130 * time.Millisecond, // ~7.7 req/sec, safely inside 500 req/min Analyst cap
	}
}

func (c *Client) HasKey() bool {
	return c.apiKey != ""
}

func (c *Client) waitRateLimit(ctx context.Context) error {
	c.rateMu.Lock()
	now := time.Now()
	if c.nextSlot.Before(now) {
		c.nextSlot = now
	}
	wait := time.Until(c.nextSlot)
	c.nextSlot = c.nextSlot.Add(c.interval)
	c.rateMu.Unlock()

	if wait <= 0 {
		return nil
	}
	t := time.NewTimer(wait)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

func (c *Client) getJSON(ctx context.Context, path string, ttl time.Duration, dst any) error {
	if c.apiKey == "" {
		return ErrNoAPIKey
	}
	cacheKey := "cg:" + path
	if c.cache != nil && ttl > 0 {
		if raw, ok := c.cache.Get(ctx, cacheKey); ok {
			return json.Unmarshal(raw, dst)
		}
	}

	if err := c.waitRateLimit(ctx); err != nil {
		return err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return c.redactErr(err)
	}
	req.Header.Set("x-cg-pro-api-key", c.apiKey)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "TailGuardQuant/1.0")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return c.redactErr(err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return c.redactErr(err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		snippet := string(body)
		if len(snippet) > 180 {
			snippet = snippet[:180]
		}
		return c.redactErr(fmt.Errorf("coingecko HTTP %d on %s: %s", resp.StatusCode, path, snippet))
	}

	if err := json.Unmarshal(body, dst); err != nil {
		return c.redactErr(err)
	}
	if c.cache != nil && ttl > 0 {
		_ = c.cache.Set(ctx, cacheKey, body, ttl)
	}
	return nil
}

func (c *Client) redactErr(err error) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	if c.apiKey != "" {
		msg = strings.ReplaceAll(msg, c.apiKey, "[REDACTED]")
	}
	return errors.New(msg)
}

func (c *Client) GetKeyUsage(ctx context.Context) (*KeyUsage, error) {
	var out KeyUsage
	if err := c.getJSON(ctx, "/key", 30*time.Second, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

func (c *Client) FetchMegafilterPools(ctx context.Context, opts MegafilterOpts) ([]PoolRecord, error) {
	q := url.Values{}
	if opts.Networks != "" {
		q.Set("networks", opts.Networks)
	} else {
		q.Set("networks", "solana")
	}
	if opts.Sort != "" {
		q.Set("sort", opts.Sort)
	}
	if opts.ReserveUSDMin > 0 {
		q.Set("reserve_in_usd_min", strconv.FormatFloat(opts.ReserveUSDMin, 'f', -1, 64))
	}
	if opts.ReserveUSDMax > 0 {
		q.Set("reserve_in_usd_max", strconv.FormatFloat(opts.ReserveUSDMax, 'f', -1, 64))
	}
	if opts.Volume24hMin > 0 {
		q.Set("h24_volume_usd_min", strconv.FormatFloat(opts.Volume24hMin, 'f', -1, 64))
	}
	if opts.PoolAgeMinHrs > 0 {
		q.Set("pool_created_hour_min", strconv.Itoa(opts.PoolAgeMinHrs))
	}
	if opts.Page > 0 {
		q.Set("page", strconv.Itoa(opts.Page))
	}

	var resp struct {
		Data []struct {
			ID         string `json:"id"`
			Attributes struct {
				Address           string `json:"address"`
				Name              string `json:"name"`
				BaseTokenPriceUSD string `json:"base_token_price_usd"`
				ReserveInUSD      string `json:"reserve_in_usd"`
				PoolCreatedAt     string `json:"pool_created_at"`
				VolumeUSD         struct {
					H24 string `json:"h24"`
				} `json:"volume_usd"`
			} `json:"attributes"`
			Relationships struct {
				Dex struct {
					Data struct {
						ID string `json:"id"`
					} `json:"data"`
				} `json:"dex"`
				BaseToken struct {
					Data struct {
						ID string `json:"id"`
					} `json:"data"`
				} `json:"base_token"`
				QuoteToken struct {
					Data struct {
						ID string `json:"id"`
					} `json:"data"`
				} `json:"quote_token"`
			} `json:"relationships"`
		} `json:"data"`
	}

	path := "/onchain/pools/megafilter?" + q.Encode()
	if err := c.getJSON(ctx, path, 60*time.Second, &resp); err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	out := make([]PoolRecord, 0, len(resp.Data))
	for _, item := range resp.Data {
		if opts.Limit > 0 && len(out) >= opts.Limit {
			break
		}
		addr := item.Attributes.Address
		if addr == "" {
			addr = strings.TrimPrefix(item.ID, "solana_")
		}
		reserve := parseFloat(item.Attributes.ReserveInUSD)
		vol := parseFloat(item.Attributes.VolumeUSD.H24)
		price := parseFloat(item.Attributes.BaseTokenPriceUSD)
		createdAt, _ := time.Parse(time.RFC3339, item.Attributes.PoolCreatedAt)
		if createdAt.IsZero() {
			createdAt = now.Add(-7 * 24 * time.Hour)
		}

		sym := strings.TrimSpace(strings.Split(item.Attributes.Name, "/")[0])
		if sym == "" {
			sym = "UNKNOWN"
		}

		status := opts.Status
		if status == "" {
			switch {
			case reserve < 2000 || vol < 200:
				status = "dead"
			case reserve < 15000:
				status = "distressed"
			default:
				status = "active"
			}
		}
		assetClass := opts.AssetClass
		if assetClass == "" {
			assetClass = "long_tail"
		}

		out = append(out, PoolRecord{
			PoolAddress:    addr,
			DexID:          item.Relationships.Dex.Data.ID,
			BaseMint:       strings.TrimPrefix(item.Relationships.BaseToken.Data.ID, "solana_"),
			QuoteMint:      strings.TrimPrefix(item.Relationships.QuoteToken.Data.ID, "solana_"),
			BaseSymbol:     sym,
			PoolName:       item.Attributes.Name,
			AssetClass:     assetClass,
			PoolCreatedAt:  createdAt,
			PriceUSD:       price,
			ReserveUSD:     reserve,
			PeakReserveUSD: reserve,
			Volume24hUSD:   vol,
			Status:         status,
			UpdatedAt:      now,
		})
	}
	return out, nil
}

func (c *Client) SearchSolanaPools(ctx context.Context, query, assetClass string) ([]PoolRecord, error) {
	path := fmt.Sprintf("/onchain/search/pools?query=%s&network=solana", url.QueryEscape(query))
	var resp struct {
		Data []struct {
			ID         string `json:"id"`
			Attributes struct {
				Address           string `json:"address"`
				Name              string `json:"name"`
				BaseTokenPriceUSD string `json:"base_token_price_usd"`
				ReserveInUSD      string `json:"reserve_in_usd"`
				PoolCreatedAt     string `json:"pool_created_at"`
				VolumeUSD         struct {
					H24 string `json:"h24"`
				} `json:"volume_usd"`
			} `json:"attributes"`
			Relationships struct {
				Dex struct {
					Data struct {
						ID string `json:"id"`
					} `json:"data"`
				} `json:"dex"`
				BaseToken struct {
					Data struct {
						ID string `json:"id"`
					} `json:"data"`
				} `json:"base_token"`
				QuoteToken struct {
					Data struct {
						ID string `json:"id"`
					} `json:"data"`
				} `json:"quote_token"`
			} `json:"relationships"`
		} `json:"data"`
	}
	if err := c.getJSON(ctx, path, 5*time.Minute, &resp); err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	out := make([]PoolRecord, 0, len(resp.Data))
	for _, item := range resp.Data {
		addr := item.Attributes.Address
		if addr == "" {
			addr = strings.TrimPrefix(item.ID, "solana_")
		}
		reserve := parseFloat(item.Attributes.ReserveInUSD)
		vol := parseFloat(item.Attributes.VolumeUSD.H24)
		price := parseFloat(item.Attributes.BaseTokenPriceUSD)
		createdAt, _ := time.Parse(time.RFC3339, item.Attributes.PoolCreatedAt)
		if createdAt.IsZero() {
			createdAt = now.Add(-30 * 24 * time.Hour)
		}
		sym := strings.TrimSpace(strings.Split(item.Attributes.Name, "/")[0])
		if sym == "" {
			sym = query
		}
		out = append(out, PoolRecord{
			PoolAddress:    addr,
			DexID:          item.Relationships.Dex.Data.ID,
			BaseMint:       strings.TrimPrefix(item.Relationships.BaseToken.Data.ID, "solana_"),
			QuoteMint:      strings.TrimPrefix(item.Relationships.QuoteToken.Data.ID, "solana_"),
			BaseSymbol:     sym,
			PoolName:       item.Attributes.Name,
			AssetClass:     assetClass,
			PoolCreatedAt:  createdAt,
			PriceUSD:       price,
			ReserveUSD:     reserve,
			PeakReserveUSD: reserve,
			Volume24hUSD:   vol,
			Status:         "active",
			UpdatedAt:      now,
		})
	}
	return out, nil
}

func (c *Client) FetchPoolOHLCV(ctx context.Context, poolAddr, timeframe string, aggregate, limit int) ([]Candle, error) {
	if timeframe == "" {
		timeframe = "hour"
	}
	if aggregate <= 0 {
		aggregate = 1
	}
	if limit <= 0 {
		limit = 168
	}
	path := fmt.Sprintf(
		"/onchain/networks/solana/pools/%s/ohlcv/%s?aggregate=%d&limit=%d&currency=usd&include_empty_intervals=true",
		url.PathEscape(poolAddr), url.PathEscape(timeframe), aggregate, limit,
	)

	var resp struct {
		Data struct {
			Attributes struct {
				OHLCVList [][]float64 `json:"ohlcv_list"`
			} `json:"attributes"`
		} `json:"data"`
	}
	if err := c.getJSON(ctx, path, 5*time.Minute, &resp); err != nil {
		return nil, err
	}

	candles := make([]Candle, 0, len(resp.Data.Attributes.OHLCVList))
	for _, row := range resp.Data.Attributes.OHLCVList {
		if len(row) < 6 {
			continue
		}
		candles = append(candles, Candle{
			PoolAddress: poolAddr,
			Timestamp:   time.Unix(int64(row[0]), 0).UTC(),
			Open:        row[1],
			High:        row[2],
			Low:         row[3],
			Close:       row[4],
			VolumeUSD:   row[5],
		})
	}
	sort.Slice(candles, func(i, j int) bool {
		return candles[i].Timestamp.Before(candles[j].Timestamp)
	})
	return candles, nil
}

func (c *Client) FetchTokenInfo(ctx context.Context, mintAddr string) (*TokenSecurityInfo, error) {
	path := fmt.Sprintf("/onchain/networks/solana/tokens/%s/info", url.PathEscape(mintAddr))
	var resp struct {
		Data struct {
			Attributes struct {
				Address     string  `json:"address"`
				Symbol      string  `json:"symbol"`
				Name        string  `json:"name"`
				GTScore     float64 `json:"gt_score"`
				CoingeckoID string  `json:"coingecko_coin_id"`
			} `json:"attributes"`
		} `json:"data"`
	}
	if err := c.getJSON(ctx, path, 5*time.Minute, &resp); err != nil {
		return nil, err
	}
	a := resp.Data.Attributes
	return &TokenSecurityInfo{
		Address:     a.Address,
		Symbol:      a.Symbol,
		Name:        a.Name,
		GTScore:     a.GTScore,
		CoingeckoID: a.CoingeckoID,
	}, nil
}

func (c *Client) FetchCoinTickers(ctx context.Context, coinID string) ([]VenueTicker, error) {
	path := fmt.Sprintf("/coins/%s/tickers?include_exchange_logo=false&order=volume_desc", url.PathEscape(coinID))
	var resp struct {
		Tickers []struct {
			Base   string `json:"base"`
			Target string `json:"target"`
			Market struct {
				Name string `json:"name"`
			} `json:"market"`
			ConvertedLast struct {
				USD float64 `json:"usd"`
			} `json:"converted_last"`
			ConvertedVolume struct {
				USD float64 `json:"usd"`
			} `json:"converted_volume"`
			TrustScore string `json:"trust_score"`
			IsStale    bool   `json:"is_stale"`
			IsAnomaly  bool   `json:"is_anomaly"`
		} `json:"tickers"`
	}
	if err := c.getJSON(ctx, path, 60*time.Second, &resp); err != nil {
		return nil, err
	}
	out := make([]VenueTicker, 0, len(resp.Tickers))
	for _, tk := range resp.Tickers {
		out = append(out, VenueTicker{
			MarketName: tk.Market.Name,
			Base:       tk.Base,
			Target:     tk.Target,
			LastUSD:    tk.ConvertedLast.USD,
			VolumeUSD:  tk.ConvertedVolume.USD,
			TrustScore: tk.TrustScore,
			IsStale:    tk.IsStale,
			IsAnomaly:  tk.IsAnomaly,
		})
	}
	return out, nil
}

func (c *Client) FetchWalletPnL(ctx context.Context, walletAddr string) (*WalletPnLSummary, error) {
	path := fmt.Sprintf("/onchain/wallets/%s/pnl?networks=solana", url.PathEscape(walletAddr))
	var raw map[string]any
	if err := c.getJSON(ctx, path, 60*time.Second, &raw); err != nil {
		return nil, err
	}
	return &WalletPnLSummary{
		Address:    walletAddr,
		RawSummary: raw,
	}, nil
}

func (c *Client) FetchTopHolders(ctx context.Context, mintAddr string) ([]TokenHolder, error) {
	path := fmt.Sprintf("/onchain/networks/solana/tokens/%s/top_holders", url.PathEscape(mintAddr))
	var resp struct {
		Data struct {
			Attributes struct {
				Holders []struct {
					Rank       int     `json:"rank"`
					Address    string  `json:"address"`
					Label      *string `json:"label"`
					Amount     string  `json:"amount"`
					Percentage string  `json:"percentage"`
					Value      string  `json:"value"`
				} `json:"holders"`
			} `json:"attributes"`
		} `json:"data"`
	}
	if err := c.getJSON(ctx, path, 2*time.Minute, &resp); err != nil {
		return nil, err
	}
	out := make([]TokenHolder, 0, len(resp.Data.Attributes.Holders))
	for _, h := range resp.Data.Attributes.Holders {
		if len(out) >= 15 {
			break
		}
		lbl := ""
		if h.Label != nil {
			lbl = *h.Label
		}
		out = append(out, TokenHolder{
			Rank:       h.Rank,
			Address:    h.Address,
			Label:      lbl,
			Amount:     parseFloat(h.Amount),
			Percentage: parseFloat(h.Percentage),
			ValueUSD:   parseFloat(h.Value),
		})
	}
	return out, nil
}

func (c *Client) FetchTopTraders(ctx context.Context, mintAddr string) ([]TopTrader, error) {
	path := fmt.Sprintf("/onchain/networks/solana/tokens/%s/top_traders", url.PathEscape(mintAddr))
	var resp struct {
		Data struct {
			Attributes struct {
				Traders []struct {
					Address        string `json:"address"`
					RealizedPnLUSD string `json:"realized_pnl_usd"`
					AvgBuyUSD      string `json:"average_buy_price_usd"`
					AvgSellUSD     string `json:"average_sell_price_usd"`
					BuyCount       int    `json:"total_buy_count"`
					SellCount      int    `json:"total_sell_count"`
				} `json:"traders"`
			} `json:"attributes"`
		} `json:"data"`
	}
	if err := c.getJSON(ctx, path, 2*time.Minute, &resp); err != nil {
		return nil, err
	}
	out := make([]TopTrader, 0, len(resp.Data.Attributes.Traders))
	for _, tr := range resp.Data.Attributes.Traders {
		if len(out) >= 10 {
			break
		}
		out = append(out, TopTrader{
			Address:        tr.Address,
			RealizedPnLUSD: parseFloat(tr.RealizedPnLUSD),
			AvgBuyUSD:      parseFloat(tr.AvgBuyUSD),
			AvgSellUSD:     parseFloat(tr.AvgSellUSD),
			BuyCount:       tr.BuyCount,
			SellCount:      tr.SellCount,
		})
	}
	return out, nil
}

func (c *Client) FetchTokenTrades(ctx context.Context, mintAddr string) ([]TokenTrade, error) {
	path := fmt.Sprintf("/onchain/networks/solana/tokens/%s/trades", url.PathEscape(mintAddr))
	var resp struct {
		Data []struct {
			Attributes struct {
				PoolDex        string `json:"pool_dex"`
				BlockTimestamp string `json:"block_timestamp"`
				TxHash         string `json:"tx_hash"`
				TxFromAddress  string `json:"tx_from_address"`
				Kind           string `json:"kind"`
				VolumeInUSD    string `json:"volume_in_usd"`
			} `json:"attributes"`
		} `json:"data"`
	}
	if err := c.getJSON(ctx, path, 30*time.Second, &resp); err != nil {
		return nil, err
	}
	out := make([]TokenTrade, 0, len(resp.Data))
	for _, item := range resp.Data {
		if len(out) >= 25 {
			break
		}
		a := item.Attributes
		out = append(out, TokenTrade{
			Timestamp: a.BlockTimestamp,
			PoolDex:   a.PoolDex,
			TxHash:    a.TxHash,
			Wallet:    a.TxFromAddress,
			Kind:      strings.ToLower(a.Kind),
			VolumeUSD: parseFloat(a.VolumeInUSD),
		})
	}
	return out, nil
}

func (c *Client) FetchTrending(ctx context.Context) ([]TrendingCoin, error) {
	var resp struct {
		Coins []struct {
			Item struct {
				ID            string `json:"id"`
				Name          string `json:"name"`
				Symbol        string `json:"symbol"`
				Thumb         string `json:"thumb"`
				MarketCapRank int    `json:"market_cap_rank"`
				Data          struct {
					Price             float64            `json:"price"`
					PriceChangePct24h map[string]float64 `json:"price_change_percentage_24h"`
				} `json:"data"`
			} `json:"item"`
		} `json:"coins"`
	}
	if err := c.getJSON(ctx, "/search/trending", 3*time.Minute, &resp); err != nil {
		return nil, err
	}
	out := make([]TrendingCoin, 0, len(resp.Coins))
	for _, entry := range resp.Coins {
		if len(out) >= 8 {
			break
		}
		it := entry.Item
		out = append(out, TrendingCoin{
			ID:            it.ID,
			Name:          it.Name,
			Symbol:        it.Symbol,
			Thumb:         it.Thumb,
			MarketCapRank: it.MarketCapRank,
			PriceUSD:      it.Data.Price,
			Change24hPct:  it.Data.PriceChangePct24h["usd"],
		})
	}
	return out, nil
}

func parseFloat(s string) float64 {
	v, err := strconv.ParseFloat(strings.TrimSpace(s), 64)
	if err != nil {
		return 0
	}
	return v
}
