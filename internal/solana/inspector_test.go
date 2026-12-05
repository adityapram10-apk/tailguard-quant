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
