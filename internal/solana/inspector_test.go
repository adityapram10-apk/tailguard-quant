package solana

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"tailguard-quant/internal/cache"
)

func TestCheckMintSafetyAndPubkeyValidation(t *testing.T) {
	if !ValidatePubkey("So11111111111111111111111111111111111111112") {
		t.Fatalf("expected valid WSOL mint pubkey")
	}
	if ValidatePubkey("not-a-valid-pubkey!!!") || ValidatePubkey("12345") {
		t.Fatalf("expected invalid pubkeys to be rejected")
	}

	rpcSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{
			"jsonrpc": "2.0",
			"id": 1,
			"result": {
				"value": {
					"data": {
						"parsed": {
							"info": {
								"decimals": 9,
								"mintAuthority": "AuthPubkey111111111111111111111111111111111",
								"freezeAuthority": null,
								"supply": "1000000000"
							},
							"type": "mint"
						}
					}
				}
			}
		}`))
	}))
	defer rpcSrv.Close()

	insp := NewInspector(rpcSrv.URL, "https://quote-api.jup.ag/v6", cache.NewStore(""), rpcSrv.Client())
	safety, err := insp.CheckMintSafety(context.Background(), "So11111111111111111111111111111111111111112")
	if err != nil {
		t.Fatalf("CheckMintSafety failed: %v", err)
	}
	if safety.MintAuthoritySafe {
		t.Fatalf("expected MintAuthoritySafe=false when mintAuthority is non-null")
	}
	if !safety.FreezeAuthoritySafe {
		t.Fatalf("expected FreezeAuthoritySafe=true when freezeAuthority is null")
	}
	if safety.Decimals != 9 {
		t.Fatalf("expected decimals=9, got %d", safety.Decimals)
	}
}

func strPtr(s string) *string { return &s }

func TestClassifyMintGradesOnlyFullyRevokedMintsAsSafe(t *testing.T) {
	got := classifyMint("MINT", TokenProgramID, nil, nil, nil, 9, "1000")
	if !got.Checked || got.RiskLevel != RiskSafe {
		t.Fatalf("expected checked SAFE, got checked=%v level=%q", got.Checked, got.RiskLevel)
	}
	if !got.Executable() {
		t.Fatal("a fully revoked spl-token mint must be executable")
	}
	if got.TokenProgram != "spl-token" {
		t.Fatalf("expected spl-token, got %q", got.TokenProgram)
	}
}

func TestClassifyMintLiveAuthorityIsCaution(t *testing.T) {
	got := classifyMint("MINT", TokenProgramID, strPtr("AuthorityPubkey"), nil, nil, 9, "1000")
	if got.RiskLevel != RiskCaution {
		t.Fatalf("expected CAUTION, got %q", got.RiskLevel)
	}
	if got.MintAuthoritySafe {
		t.Fatal("mint authority must not be reported safe while it is live")
	}
	if got.Executable() {
		t.Fatal("a mint with a live authority must never be executable")
	}
}

func TestClassifyMintBothAuthoritiesIsHighRisk(t *testing.T) {
	got := classifyMint("MINT", TokenProgramID, strPtr("A"), strPtr("F"), nil, 9, "1000")
	if got.RiskLevel != RiskHigh {
		t.Fatalf("expected HIGH_RISK, got %q", got.RiskLevel)
	}
}

func TestClassifyMintToken2022IssuerControlIsHighRisk(t *testing.T) {
	cases := [][]string{
		{"permanentDelegate"},
		{"transferHook"},
		{"pausableConfig"},
		{"metadataPointer", "transferFeeConfig"},
	}
	for _, exts := range cases {
		got := classifyMint("MINT", Token2022ProgramID, nil, nil, exts, 8, "1")
		if got.RiskLevel != RiskHigh {
			t.Fatalf("extensions %v must be HIGH_RISK, got %q", exts, got.RiskLevel)
		}
		if got.Executable() {
			t.Fatalf("extensions %v must veto execution", exts)
		}
		if got.TokenProgram != "token-2022" {
			t.Fatalf("expected token-2022, got %q", got.TokenProgram)
		}
	}
}

func TestClassifyMintIgnoresHarmlessExtensions(t *testing.T) {
	got := classifyMint("MINT", Token2022ProgramID, nil, nil, []string{"metadataPointer", "tokenMetadata"}, 8, "1")
	if got.RiskLevel != RiskSafe {
		t.Fatalf("harmless extensions must stay SAFE, got %q", got.RiskLevel)
	}
	if len(got.RiskyExtensions) != 0 {
		t.Fatalf("expected no risky extensions, got %v", got.RiskyExtensions)
	}
}

func TestUnverifiedFailsClosed(t *testing.T) {
	got := Unverified("MINT")
	if got.Checked {
		t.Fatal("unverified must not be marked as checked")
	}
	if got.MintAuthoritySafe || got.FreezeAuthoritySafe {
		t.Fatal("an unverified mint must never be reported as safe")
	}
	if got.RiskLevel != RiskUnverified {
		t.Fatalf("expected UNVERIFIED, got %q", got.RiskLevel)
	}
	if got.Executable() {
		t.Fatal("an unverified mint must never be executable")
	}
}
