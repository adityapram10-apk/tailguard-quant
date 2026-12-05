package config

import (
	"fmt"
	"strings"
	"testing"
)

func TestLoad_SupportsPrimaryAndFallbackEnvWithoutLeakingKey(t *testing.T) {
	t.Setenv("COINGECKO_API_KEY", "")
	t.Setenv("CG_PRO_API_KEY", "")
	t.Setenv("TAILGUARD_DOTENV_PATH", "/nonexistent/.env")

	cfgEmpty := Load()
	if cfgEmpty.Mode() != "SEEDED_SNAPSHOT" {
		t.Fatalf("expected SEEDED_SNAPSHOT when no key set, got %q", cfgEmpty.Mode())
	}

	t.Setenv("CG_PRO_API_KEY", "secret-fallback-key")
	cfgFallback := Load()
	if cfgFallback.Mode() != "LIVE_ANALYST" {
		t.Fatalf("expected LIVE_ANALYST via CG_PRO_API_KEY fallback, got %q", cfgFallback.Mode())
	}

	t.Setenv("COINGECKO_API_KEY", "secret-primary-key")
	cfgPrimary := Load()
	if cfgPrimary.CoinGeckoAPIKey != "secret-primary-key" {
		t.Fatalf("expected primary key to take precedence")
	}

	summary := fmt.Sprint(cfgPrimary.RedactedSummary())
	if strings.Contains(summary, "secret-primary-key") || strings.Contains(summary, "secret-fallback-key") {
		t.Fatalf("RedactedSummary leaked API key: %s", summary)
	}
	if !strings.Contains(summary, "LIVE_ANALYST") {
		t.Fatalf("expected RedactedSummary to include mode, got: %s", summary)
	}
}
