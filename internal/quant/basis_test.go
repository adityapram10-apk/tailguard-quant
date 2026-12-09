package quant

import (
	"strings"
	"testing"

	"tailguard-quant/internal/coingecko"
)

func TestComputeBasis_FiltersStaleAndNonUSDTickers(t *testing.T) {
	inputs := []AssetVenueSnapshot{
		{
			Pool: coingecko.PoolRecord{
				PoolAddress:     "SolPool1",
				DexID:           "raydium",
				BaseMint:        "So11111111111111111111111111111111111111112",
				BaseSymbol:      "SOL",
				CoinGeckoCoinID: "wrapped-solana",
				PriceUSD:        140.00,
				ReserveUSD:      2500000,
				Volume24hUSD:    15000000,
				GTScore:         90,
				Status:          "active",
			},
			Tickers: []coingecko.VenueTicker{
				{MarketName: "Binance", Base: "SOL", Target: "USDT", LastUSD: 142.80, VolumeUSD: 5000000, TrustScore: "green", IsStale: false},
				{MarketName: "StaleEx", Base: "SOL", Target: "USD", LastUSD: 300.00, VolumeUSD: 5000000, TrustScore: "green", IsStale: true},
				{MarketName: "ScamEx", Base: "SOL", Target: "USD", LastUSD: 999.00, VolumeUSD: 50, TrustScore: "red", IsStale: false},
				{MarketName: "NonStable", Base: "SOL", Target: "ETH", LastUSD: 0.05, VolumeUSD: 900000, TrustScore: "green", IsStale: false},
			},
			MintAuthoritySafe:   true,
			FreezeAuthoritySafe: true,
		},
	}

	opps := ComputeBasisOpportunities(inputs, 2500)
	if len(opps) != 1 {
		t.Fatalf("expected 1 opportunity, got %d", len(opps))
	}
	opp := opps[0]
	if opp.RefPriceUSD < 142.7 || opp.RefPriceUSD > 142.9 {
		t.Fatalf("expected RefPriceUSD ~142.80 from trusted USD ticker only, got %.4f", opp.RefPriceUSD)
	}
	// Gross spread = (142.80 - 140.00) / 140.00 = +200 bps
	if opp.GrossBps < 195 || opp.GrossBps > 205 {
		t.Fatalf("expected GrossBps ~200, got %.2f", opp.GrossBps)
	}
	if opp.NetBps >= opp.GrossBps {
		t.Fatalf("expected NetBps (%.2f) < GrossBps (%.2f) after slippage+fees", opp.NetBps, opp.GrossBps)
	}
	if opp.Direction != "BUY_SOLANA_DEX" {
		t.Fatalf("expected BUY_SOLANA_DEX when Solana DEX < global ref, got %q", opp.Direction)
	}
}

// An arbitrage engine that treats "we could not check" as "it is fine" is how
// bots walk into honeypots. These lock the fail-closed contract down.
func TestBasisFailsClosedWhenOnChainStateIsUnknown(t *testing.T) {
	in := []AssetVenueSnapshot{{
		Pool: coingecko.PoolRecord{
			PoolAddress: "POOL", BaseMint: "MINT", BaseSymbol: "TAIL", DexID: "orca",
			PriceUSD: 100, ReserveUSD: 5_000_000, Volume24hUSD: 1_000_000,
		},
		Tickers: []coingecko.VenueTicker{
			{MarketName: "Binance", Target: "USDT", LastUSD: 110, VolumeUSD: 10_000_000, TrustScore: "green"},
		},
		OnChainChecked: false,
	}}
	got := ComputeBasisOpportunities(in, 1000)
	if len(got) != 1 {
		t.Fatalf("expected 1 opportunity, got %d", len(got))
	}
	if got[0].NetBps <= 5 {
		t.Fatalf("test fixture must be profitable before the veto, net=%v", got[0].NetBps)
	}
	if got[0].Executable {
		t.Fatal("an unverified mint must never be executable")
	}
	if got[0].ExecutionBlocked == "" {
		t.Fatal("a vetoed opportunity must explain why it was blocked")
	}
	if got[0].OnChainRiskLevel != "UNVERIFIED" {
		t.Fatalf("expected UNVERIFIED, got %q", got[0].OnChainRiskLevel)
	}
}

func TestBasisVetoesProfitableButHighRiskMints(t *testing.T) {
	in := []AssetVenueSnapshot{{
		Pool: coingecko.PoolRecord{
			PoolAddress: "POOL", BaseMint: "MINT", BaseSymbol: "NVDAx", DexID: "raydium-clmm",
			PriceUSD: 100, ReserveUSD: 5_000_000, Volume24hUSD: 1_000_000,
		},
		Tickers: []coingecko.VenueTicker{
			{MarketName: "Binance", Target: "USDT", LastUSD: 110, VolumeUSD: 10_000_000, TrustScore: "green"},
		},
		OnChainChecked:      true,
		MintAuthoritySafe:   false,
		FreezeAuthoritySafe: false,
		OnChainRiskLevel:    "HIGH_RISK",
		RiskyExtensions:     []string{"permanentDelegate"},
		RiskReasons:         []string{"Permanent delegate can move or burn tokens from ANY wallet without consent"},
	}}
	got := ComputeBasisOpportunities(in, 1000)
	if got[0].Executable {
		t.Fatal("a HIGH_RISK mint must never be executable no matter how wide the spread")
	}
	if !strings.Contains(got[0].ExecutionBlocked, "permanent delegate") &&
		!strings.Contains(got[0].ExecutionBlocked, "Permanent delegate") {
		t.Fatalf("veto reason must name the real on-chain cause, got %q", got[0].ExecutionBlocked)
	}
}

func TestBasisAllowsVerifiedSafeMints(t *testing.T) {
	in := []AssetVenueSnapshot{{
		Pool: coingecko.PoolRecord{
			PoolAddress: "POOL", BaseMint: "MINT", BaseSymbol: "SOL", DexID: "orca",
			PriceUSD: 100, ReserveUSD: 5_000_000, Volume24hUSD: 1_000_000,
		},
		Tickers: []coingecko.VenueTicker{
			{MarketName: "Binance", Target: "USDT", LastUSD: 110, VolumeUSD: 10_000_000, TrustScore: "green"},
		},
		OnChainChecked:      true,
		MintAuthoritySafe:   true,
		FreezeAuthoritySafe: true,
		OnChainRiskLevel:    "SAFE",
	}}
	got := ComputeBasisOpportunities(in, 1000)
	if !got[0].Executable {
		t.Fatalf("a verified-safe profitable spread must stay executable, blocked=%q", got[0].ExecutionBlocked)
	}
	if got[0].ExecutionBlocked != "" {
		t.Fatalf("an executable opportunity must carry no veto reason, got %q", got[0].ExecutionBlocked)
	}
}

// One broken venue must not be reported as free money. This is the guard that
// stops a scanner from "finding" 400 bps of risk-free edge on SOL because a
// single low-quality DEX is quoting stale.
func TestBasisRejectsCrossPoolQuoteOutliers(t *testing.T) {
	safe := func(addr, dex string, price float64) AssetVenueSnapshot {
		return AssetVenueSnapshot{
			Pool: coingecko.PoolRecord{
				PoolAddress: addr, BaseMint: "MINT", BaseSymbol: "SOL", DexID: dex,
				CoinGeckoCoinID: "solana",
				PriceUSD:        price, ReserveUSD: 5_000_000, Volume24hUSD: 1_000_000,
			},
			Tickers: []coingecko.VenueTicker{
				{MarketName: "Binance", Target: "USDT", LastUSD: 62.16, VolumeUSD: 10_000_000, TrustScore: "green"},
			},
			OnChainChecked:      true,
			MintAuthoritySafe:   true,
			FreezeAuthoritySafe: true,
			OnChainRiskLevel:    "SAFE",
		}
	}
	// Three healthy pools near $62.2 and one broken venue printing $59.55.
	got := ComputeBasisOpportunities([]AssetVenueSnapshot{
		safe("POOL_A", "orca", 62.21),
		safe("POOL_B", "raydium", 62.20),
		safe("POOL_C", "meteora", 62.23),
		safe("POOL_BROKEN", "zerofi", 59.55),
	}, 1000)

	byAddr := map[string]BasisOpportunity{}
	for _, o := range got {
		byAddr[o.PoolAddress] = o
	}

	broken, ok := byAddr["POOL_BROKEN"]
	if !ok {
		t.Fatal("the outlier pool must still be reported, only vetoed")
	}
	if !broken.QuoteOutlier {
		t.Fatalf("a %.0f bps deviation must be flagged as a quote outlier", broken.DeviationBps)
	}
	if broken.Executable {
		t.Fatal("a broken venue quote must never be executable")
	}
	if !strings.Contains(broken.ExecutionBlocked, "Quote outlier") {
		t.Fatalf("veto reason must name the outlier, got %q", broken.ExecutionBlocked)
	}
	if broken.ConsensusPriceUSD < 62 || broken.ConsensusPriceUSD > 62.5 {
		t.Fatalf("consensus price should be the cross-pool median near 62.21, got %v", broken.ConsensusPriceUSD)
	}

	for _, addr := range []string{"POOL_A", "POOL_B", "POOL_C"} {
		if byAddr[addr].QuoteOutlier {
			t.Fatalf("%s sits on the median and must not be flagged", addr)
		}
	}
}

func TestBasisSkipsConsensusGuardWithTooFewPools(t *testing.T) {
	in := []AssetVenueSnapshot{{
		Pool: coingecko.PoolRecord{
			PoolAddress: "ONLY", BaseMint: "MINT", BaseSymbol: "TAIL", DexID: "orca",
			CoinGeckoCoinID: "tail", PriceUSD: 100, ReserveUSD: 5_000_000,
		},
		Tickers: []coingecko.VenueTicker{
			{MarketName: "Binance", Target: "USDT", LastUSD: 110, VolumeUSD: 10_000_000, TrustScore: "green"},
		},
		OnChainChecked: true, MintAuthoritySafe: true, FreezeAuthoritySafe: true, OnChainRiskLevel: "SAFE",
	}}
	got := ComputeBasisOpportunities(in, 1000)
	if got[0].QuoteOutlier {
		t.Fatal("a single pool has no cross-pool consensus to deviate from")
	}
	if !got[0].Executable {
		t.Fatalf("a lone verified-safe pool must stay executable, blocked=%q", got[0].ExecutionBlocked)
	}
}
