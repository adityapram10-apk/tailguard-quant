package coingecko

import "time"

type KeyUsage struct {
	Plan                          string `json:"plan"`
	RateLimitRequestPerMinute     int    `json:"rate_limit_request_per_minute"`
	MonthlyCallCredit             int64  `json:"monthly_call_credit"`
	CurrentTotalMonthlyCalls      int64  `json:"current_total_monthly_calls"`
	CurrentRemainingMonthlyCalls  int64  `json:"current_remaining_monthly_calls"`
}

type MegafilterOpts struct {
	Networks      string
	Sort          string
	ReserveUSDMin float64
	ReserveUSDMax float64
	Volume24hMin  float64
	PoolAgeMinHrs int
	Page          int
	Limit         int
	AssetClass    string
	Status        string
}

type PoolRecord struct {
	PoolAddress     string    `json:"pool_address"`
	DexID           string    `json:"dex_id"`
	BaseMint        string    `json:"base_mint"`
	QuoteMint       string    `json:"quote_mint"`
	BaseSymbol      string    `json:"base_symbol"`
	PoolName        string    `json:"pool_name"`
	CoinGeckoCoinID string    `json:"coingecko_coin_id"`
	AssetClass      string    `json:"asset_class"` // long_tail | tokenized_rwa | major
	PoolCreatedAt   time.Time `json:"pool_created_at"`
	PriceUSD        float64   `json:"price_usd"`
	ReserveUSD      float64   `json:"reserve_usd"`
	PeakReserveUSD  float64   `json:"peak_reserve_usd"`
	Volume24hUSD    float64   `json:"volume_24h_usd"`
	Status          string    `json:"status"` // active | distressed | dead
	GTScore         float64   `json:"gt_score"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type Candle struct {
	PoolAddress         string    `json:"pool_address"`
	Timestamp           time.Time `json:"ts"`
	Open                float64   `json:"open"`
	High                float64   `json:"high"`
	Low                 float64   `json:"low"`
	Close               float64   `json:"close"`
	VolumeUSD           float64   `json:"volume_usd"`
	EstimatedReserveUSD float64   `json:"estimated_reserve_usd"`
}

type TokenSecurityInfo struct {
	Address     string  `json:"address"`
	Symbol      string  `json:"symbol"`
	Name        string  `json:"name"`
	GTScore     float64 `json:"gt_score"`
	CoingeckoID string  `json:"coingecko_coin_id"`
}

type VenueTicker struct {
	MarketName    string  `json:"market_name"`
	Base          string  `json:"base"`
	Target        string  `json:"target"`
	LastUSD       float64 `json:"last_usd"`
	VolumeUSD     float64 `json:"volume_usd"`
	TrustScore    string  `json:"trust_score"`
	IsStale       bool    `json:"is_stale"`
	IsAnomaly     bool    `json:"is_anomaly"`
}

type WalletPnLSummary struct {
	Address            string         `json:"address"`
	TotalRealizedUSD   float64        `json:"total_realized_usd"`
	TotalUnrealizedUSD float64        `json:"total_unrealized_usd"`
	WinRatePct         float64        `json:"win_rate_pct"`
	RawSummary         map[string]any `json:"raw_summary,omitempty"`
}

type TokenHolder struct {
	Rank       int     `json:"rank"`
	Address    string  `json:"address"`
	Label      string  `json:"label,omitempty"`
	Amount     float64 `json:"amount"`
	Percentage float64 `json:"percentage"`
	ValueUSD   float64 `json:"value_usd"`
}

type TopTrader struct {
	Address        string  `json:"address"`
	RealizedPnLUSD float64 `json:"realized_pnl_usd"`
	AvgBuyUSD      float64 `json:"avg_buy_usd"`
	AvgSellUSD     float64 `json:"avg_sell_usd"`
	BuyCount       int     `json:"buy_count"`
	SellCount      int     `json:"sell_count"`
}

type TokenTrade struct {
	Timestamp string  `json:"timestamp"`
	PoolDex   string  `json:"pool_dex"`
	TxHash    string  `json:"tx_hash"`
	Wallet    string  `json:"wallet"`
	Kind      string  `json:"kind"` // buy | sell
	VolumeUSD float64 `json:"volume_usd"`
}

type TrendingCoin struct {
	ID           string  `json:"id"`
	Name         string  `json:"name"`
	Symbol       string  `json:"symbol"`
	Thumb        string  `json:"thumb"`
	MarketCapRank int    `json:"market_cap_rank"`
	PriceUSD     float64 `json:"price_usd"`
	Change24hPct float64 `json:"change_24h_pct"`
}
