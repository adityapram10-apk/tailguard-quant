package solana

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"tailguard-quant/internal/cache"
)

const (
	USDCMainnetMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
	WSOLMainnetMint = "So11111111111111111111111111111111111111112"
	MainnetChainID  = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp"
)

// Token program owners. A mint owned by Token-2022 can carry extensions
// that hand the issuer unilateral power over a holder's balance.
const (
	TokenProgramID     = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
	Token2022ProgramID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb"
)

// DangerousExtensions are the Token-2022 extensions that make a position
// non-exitable or seizable by the issuer. These veto execution.
var DangerousExtensions = map[string]string{
	"permanentDelegate":        "Permanent delegate can move or burn tokens from ANY wallet without consent",
	"transferHook":             "Transfer hook can execute issuer code on every transfer and block exits",
	"pausableConfig":           "Issuer can globally pause all transfers, trapping open positions",
	"confidentialTransferMint": "Confidential transfers obscure true supply and flow",
	"transferFeeConfig":        "Issuer-controlled transfer fee can be raised against open positions",
	"defaultAccountState":      "New token accounts can be frozen by default on arrival",
}

// Risk levels, highest severity last.
const (
	RiskUnverified = "UNVERIFIED"
	RiskSafe       = "SAFE"
	RiskCaution    = "CAUTION"
	RiskHigh       = "HIGH_RISK"
)

type MintSafety struct {
	Mint                string   `json:"mint"`
	Checked             bool     `json:"checked"`
	TokenProgram        string   `json:"token_program"`
	MintAuthority       string   `json:"mint_authority,omitempty"`
	FreezeAuthority     string   `json:"freeze_authority,omitempty"`
	MintAuthoritySafe   bool     `json:"mint_authority_safe"`
	FreezeAuthoritySafe bool     `json:"freeze_authority_safe"`
	RiskyExtensions     []string `json:"risky_extensions"`
	RiskLevel           string   `json:"risk_level"`
	RiskReasons         []string `json:"risk_reasons"`
	Decimals            int      `json:"decimals"`
	Supply              string   `json:"supply"`
}

// Executable reports whether it is safe to build a swap for this mint.
// Unverified is never treated as safe.
func (m MintSafety) Executable() bool {
	return m.Checked && m.RiskLevel == RiskSafe
}

func tokenProgramName(owner string) string {
	switch owner {
	case TokenProgramID:
		return "spl-token"
	case Token2022ProgramID:
		return "token-2022"
	default:
		return "unknown"
	}
}

// classifyMint turns raw mint account state into a risk verdict. Pure, so it
// is directly unit-testable without touching the network.
func classifyMint(mint, owner string, mintAuthority, freezeAuthority *string, extensions []string, decimals int, supply string) MintSafety {
	out := MintSafety{
		Mint:            mint,
		Checked:         true,
		TokenProgram:    tokenProgramName(owner),
		Decimals:        decimals,
		Supply:          supply,
		RiskyExtensions: []string{},
		RiskReasons:     []string{},
	}
	if mintAuthority != nil && *mintAuthority != "" {
		out.MintAuthority = *mintAuthority
	}
	if freezeAuthority != nil && *freezeAuthority != "" {
		out.FreezeAuthority = *freezeAuthority
	}
	out.MintAuthoritySafe = out.MintAuthority == ""
	out.FreezeAuthoritySafe = out.FreezeAuthority == ""

	for _, e := range extensions {
		if desc, bad := DangerousExtensions[e]; bad {
			out.RiskyExtensions = append(out.RiskyExtensions, e)
			out.RiskReasons = append(out.RiskReasons, e+": "+desc)
		}
	}
	if !out.MintAuthoritySafe {
		out.RiskReasons = append(out.RiskReasons, "Mint authority still live — supply can be inflated at will")
	}
	if !out.FreezeAuthoritySafe {
		out.RiskReasons = append(out.RiskReasons, "Freeze authority still live — your token account can be frozen")
	}

	switch {
	case len(out.RiskyExtensions) > 0 || (!out.MintAuthoritySafe && !out.FreezeAuthoritySafe):
		out.RiskLevel = RiskHigh
	case !out.MintAuthoritySafe || !out.FreezeAuthoritySafe:
		out.RiskLevel = RiskCaution
	default:
		out.RiskLevel = RiskSafe
		out.RiskReasons = append(out.RiskReasons, "Mint and freeze authority both revoked, no issuer-control extensions present")
	}
	return out
}

// Unverified is the fail-closed default: an unreachable RPC never yields a
// green badge.
func Unverified(mint string) MintSafety {
	return MintSafety{
		Mint:            mint,
		Checked:         false,
		TokenProgram:    "unknown",
		RiskyExtensions: []string{},
		RiskLevel:       RiskUnverified,
		RiskReasons:     []string{"Solana mainnet RPC did not confirm this mint — treated as unverified, not as safe"},
	}
}

type JupiterQuote struct {
	InputMint      string          `json:"inputMint"`
	OutputMint     string          `json:"outputMint"`
	InAmount       string          `json:"inAmount"`
	OutAmount      string          `json:"outAmount"`
	PriceImpactPct string          `json:"priceImpactPct"`
	Raw            json.RawMessage `json:"-"`
}

type Inspector struct {
	rpcURL     string
	jupiterURL string
	cache      cache.Store
	httpClient *http.Client
}

func NewInspector(rpcURL, jupiterURL string, c cache.Store, httpClient *http.Client) *Inspector {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 8 * time.Second}
	}
	return &Inspector{
		rpcURL:     strings.TrimSpace(rpcURL),
		jupiterURL: strings.TrimRight(strings.TrimSpace(jupiterURL), "/"),
		cache:      c,
		httpClient: httpClient,
	}
}

func (i *Inspector) CheckMintSafety(ctx context.Context, mint string) (MintSafety, error) {
	if !ValidatePubkey(mint) {
		return MintSafety{}, errors.New("invalid solana mint pubkey")
	}
	cacheKey := "sol:mint:" + mint
	if i.cache != nil {
		if raw, ok := i.cache.Get(ctx, cacheKey); ok {
			var cached MintSafety
			if json.Unmarshal(raw, &cached) == nil {
				return cached, nil
			}
		}
	}

	payload, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  "getAccountInfo",
		"params": []any{
			mint,
			map[string]any{"encoding": "jsonParsed"},
		},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, i.rpcURL, bytes.NewReader(payload))
	if err != nil {
		return MintSafety{}, err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := i.httpClient.Do(req)
	if err != nil {
		return MintSafety{}, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return MintSafety{}, err
	}
	if resp.StatusCode != http.StatusOK {
		return MintSafety{}, fmt.Errorf("solana RPC HTTP %d", resp.StatusCode)
	}

	var rpcResp struct {
		Result struct {
			Value *struct {
				Data struct {
					Parsed struct {
						Info struct {
							Decimals        int     `json:"decimals"`
							MintAuthority   *string `json:"mintAuthority"`
							FreezeAuthority *string `json:"freezeAuthority"`
							Supply          string  `json:"supply"`
							Extensions      []struct {
								Extension string `json:"extension"`
							} `json:"extensions"`
						} `json:"info"`
					} `json:"parsed"`
				} `json:"data"`
				Owner string `json:"owner"`
			} `json:"value"`
		} `json:"result"`
	}
	if err := json.Unmarshal(body, &rpcResp); err != nil {
		return MintSafety{}, err
	}
	if rpcResp.Result.Value == nil {
		return MintSafety{}, errors.New("mint account not found on solana rpc")
	}
	info := rpcResp.Result.Value.Data.Parsed.Info
	exts := make([]string, 0, len(info.Extensions))
	for _, e := range info.Extensions {
		exts = append(exts, e.Extension)
	}
	out := classifyMint(
		mint,
		rpcResp.Result.Value.Owner,
		info.MintAuthority,
		info.FreezeAuthority,
		exts,
		info.Decimals,
		info.Supply,
	)
	if i.cache != nil {
		if raw, err := json.Marshal(out); err == nil {
			_ = i.cache.Set(ctx, cacheKey, raw, 10*time.Minute)
		}
	}
	return out, nil
}

func (i *Inspector) GetJupiterQuote(ctx context.Context, inMint, outMint string, amountBaseUnits uint64, slippageBps int) (*JupiterQuote, error) {
	if !ValidatePubkey(inMint) || !ValidatePubkey(outMint) {
		return nil, errors.New("invalid input or output mint")
	}
	if slippageBps <= 0 {
		slippageBps = 50
	}
	q := url.Values{}
	q.Set("inputMint", inMint)
	q.Set("outputMint", outMint)
	q.Set("amount", strconv.FormatUint(amountBaseUnits, 10))
	q.Set("slippageBps", strconv.Itoa(slippageBps))

	endpoint := i.jupiterURL + "/quote?" + q.Encode()
	cacheKey := "jup:q:" + q.Encode()
	if i.cache != nil {
		if raw, ok := i.cache.Get(ctx, cacheKey); ok {
			var qt JupiterQuote
			if json.Unmarshal(raw, &qt) == nil {
				qt.Raw = raw
				return &qt, nil
			}
		}
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	resp, err := i.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("jupiter quote HTTP %d", resp.StatusCode)
	}
	var qt JupiterQuote
	if err := json.Unmarshal(body, &qt); err != nil {
		return nil, err
	}
	qt.Raw = body
	if i.cache != nil {
		_ = i.cache.Set(ctx, cacheKey, body, 15*time.Second)
	}
	return &qt, nil
}

func (i *Inspector) BuildSwapTransaction(ctx context.Context, userPubkey string, quote *JupiterQuote) (string, error) {
	if !ValidatePubkey(userPubkey) {
		return "", errors.New("invalid solana wallet pubkey")
	}
	if quote == nil || len(quote.Raw) == 0 {
		return "", errors.New("missing jupiter quote")
	}
	reqBody, _ := json.Marshal(map[string]any{
		"quoteResponse":             json.RawMessage(quote.Raw),
		"userPublicKey":             userPubkey,
		"wrapAndUnwrapSol":          true,
		"dynamicComputeUnitLimit":   true,
		"prioritizationFeeLamports": "auto",
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, i.jupiterURL+"/swap", bytes.NewReader(reqBody))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := i.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return "", err
	}
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("jupiter swap HTTP %d", resp.StatusCode)
	}
	var parsed struct {
		SwapTransaction string `json:"swapTransaction"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", err
	}
	if parsed.SwapTransaction == "" {
		return "", errors.New("empty swapTransaction returned by jupiter")
	}
	return parsed.SwapTransaction, nil
}

const b58Alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

// ValidatePubkey verifies a Solana base58 string decodes to exactly 32 bytes.
func ValidatePubkey(s string) bool {
	if len(s) < 32 || len(s) > 44 {
		return false
	}
	val := big.NewInt(0)
	base := big.NewInt(58)
	for i := 0; i < len(s); i++ {
		idx := strings.IndexByte(b58Alphabet, s[i])
		if idx < 0 {
			return false
		}
		val.Mul(val, base)
		val.Add(val, big.NewInt(int64(idx)))
	}
	decoded := val.Bytes()
	leadingZeros := 0
	for i := 0; i < len(s) && s[i] == '1'; i++ {
		leadingZeros++
	}
	return len(decoded)+leadingZeros == 32
}
