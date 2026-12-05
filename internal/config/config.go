package config

import (
	"bufio"
	"os"
	"strings"
)

type Config struct {
	Port              string
	CoinGeckoAPIKey   string
	CoinGeckoBaseURL  string
	ClickHouseHTTPURL string
	ClickHouseDB      string
	ValkeyAddr        string
	SolanaRPCURL      string
	JupiterAPIURL     string
	SeedPath          string
	AllowedOrigin     string
}

func Load() Config {
	dotenvPath := os.Getenv("TAILGUARD_DOTENV_PATH")
	if dotenvPath == "" {
		dotenvPath = ".env"
	}
	fileEnv := parseDotEnv(dotenvPath)

	get := func(key, fallback string) string {
		if v := strings.TrimSpace(os.Getenv(key)); v != "" {
			return v
		}
		if v := strings.TrimSpace(fileEnv[key]); v != "" {
			return v
		}
		return fallback
	}

	apiKey := get("COINGECKO_API_KEY", "")
	if apiKey == "" {
		apiKey = get("CG_PRO_API_KEY", "")
	}

	return Config{
		Port:              get("PORT", "8080"),
		CoinGeckoAPIKey:   apiKey,
		CoinGeckoBaseURL:  strings.TrimRight(get("COINGECKO_BASE_URL", "https://pro-api.coingecko.com/api/v3"), "/"),
		ClickHouseHTTPURL: strings.TrimRight(get("CLICKHOUSE_HTTP_URL", "http://localhost:8123"), "/"),
		ClickHouseDB:      get("CLICKHOUSE_DB", "tailguard"),
		ValkeyAddr:        get("VALKEY_ADDR", ""),
		SolanaRPCURL:      get("SOLANA_RPC_URL", "https://api.mainnet-beta.solana.com"),
		JupiterAPIURL:     strings.TrimRight(get("JUPITER_API_URL", "https://quote-api.jup.ag/v6"), "/"),
		SeedPath:          get("SEED_PATH", "db/seed/solana_longtail_seed.json.gz"),
		AllowedOrigin:     get("ALLOWED_ORIGIN", "*"),
	}
}

func (c Config) Mode() string {
	if strings.TrimSpace(c.CoinGeckoAPIKey) != "" {
		return "LIVE_ANALYST"
	}
	return "SEEDED_SNAPSHOT"
}

func (c Config) RedactedSummary() map[string]any {
	return map[string]any{
		"mode":                c.Mode(),
		"api_key_configured":  strings.TrimSpace(c.CoinGeckoAPIKey) != "",
		"coingecko_base_url":  c.CoinGeckoBaseURL,
		"clickhouse_http_url": c.ClickHouseHTTPURL,
		"clickhouse_db":       c.ClickHouseDB,
		"valkey_configured":   strings.TrimSpace(c.ValkeyAddr) != "",
		"solana_rpc_url":      c.SolanaRPCURL,
		"port":                c.Port,
	}
}

func parseDotEnv(path string) map[string]string {
	out := make(map[string]string)
	f, err := os.Open(path)
	if err != nil {
		return out
	}
	defer f.Close()

	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.Trim(strings.TrimSpace(v), `"'`)
		if k != "" {
			out[k] = v
		}
	}
	return out
}
