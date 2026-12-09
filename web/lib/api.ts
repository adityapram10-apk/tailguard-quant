export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";

export interface EquityPoint {
  ts: string;
  equity: number;
}

export interface MetricsAndCurve {
  total_return_pct: number;
  max_drawdown_pct: number;
  win_rate_pct: number;
  sharpe_ratio: number;
  trades_count: number;
  pools_evaluated: number;
  equity_curve: EquityPoint[];
}

export interface TradeForensic {
  pool_address: string;
  symbol: string;
  pool_status: string;
  entry_time: string;
  exit_time: string;
  entry_price_usd: number;
  exit_price_usd: number;
  slippage_bps: number;
  net_return_pct: number;
  included_in_naive: boolean;
  rug_casualty: boolean;
}

export interface BacktestComparison {
  request: {
    strategy: string;
    cohort: string;
    trade_size_usd: number;
    entry_return_pct: number;
    hold_hours: number;
  };
  naive: MetricsAndCurve;
  true_survivorship_free: MetricsAndCurve;
  bias_inflation_pct: number;
  rug_casualties: number;
  forensic_trades: TradeForensic[];
}

export interface BasisOpportunity {
  pool_address: string;
  base_mint: string;
  symbol: string;
  asset_class: string;
  solana_dex: string;
  solana_price_usd: number;
  ref_venue: string;
  ref_price_usd: number;
  gross_bps: number;
  est_slippage_bps: number;
  net_bps: number;
  direction: string;
  reserve_usd: number;
  volume_24h_usd: number;
  gt_score: number;
  solana_price_is_live: boolean;
  ref_source: string;
  ref_price_is_live: boolean;
  on_chain_checked: boolean;
  on_chain_risk_level: "SAFE" | "CAUTION" | "HIGH_RISK" | "UNVERIFIED";
  mint_authority_safe: boolean;
  freeze_authority_safe: boolean;
  token_program: "spl-token" | "token-2022" | "unknown";
  issuer_control_context: "regulated_issuer" | "permissionless";
  risky_extensions: string[];
  risk_reasons: string[];
  quote_outlier: boolean;
  deviation_from_consensus_bps: number;
  consensus_price_usd: number | null;
  executable: boolean;
  execution_blocked_reason: string | null;
}

export interface BasisResponse {
  trade_size_usd: number;
  count: number;
  opportunities: BasisOpportunity[];
  integrity: {
    on_chain_verified: number;
    on_chain_unverified: number;
    profitable_but_vetoed: number;
    quote_outliers_rejected: number;
    executable: number;
    rpc: string;
  };
  data: {
    dex_price_refreshed_at: string | null;
    snapshot_at: string;
    mode: string;
  };
}

export interface MintSafety {
  mint: string;
  checked: boolean;
  token_program: "spl-token" | "token-2022" | "unknown";
  mint_authority: string | null;
  freeze_authority: string | null;
  mint_authority_safe: boolean;
  freeze_authority_safe: boolean;
  risky_extensions: string[];
  decimals: number;
  supply: string;
  risk_level: "SAFE" | "CAUTION" | "HIGH_RISK" | "UNVERIFIED";
  risk_reasons: string[];
  verified_at: string | null;
}

export interface TelemetryData {
  config: {
    mode: string;
    api_key_configured: boolean;
    clickhouse_db: string;
    valkey_configured: boolean;
  };
  store: {
    backend: string;
    pools_count: number;
    candles_count: number;
    active_pools: number;
    dead_pools: number;
    rwa_pools: number;
  };
  cache: {
    backend: string;
    hits: number;
    misses: number;
    hit_ratio: number;
  };
  quota?: {
    plan: string;
    rate_limit_request_per_minute: number;
    monthly_call_credit: number;
    current_total_monthly_calls: number;
    current_remaining_monthly_calls: number;
  };
  live?: {
    spot_refreshed_at: string | null;
    pools_live: number;
    spot_source: string | null;
    cohort_snapshot_at: string;
    cohort_frozen_by_design: boolean;
  };
  on_chain?: {
    rpc: string;
    mints_verified: number;
    mints_unverified: number;
    high_risk: number;
    caution: number;
    safe: number;
    token_2022: number;
  };
  last_sync: string;
  endpoints_used: string[];
  on_chain_endpoints_used?: string[];
}

export interface PoolWithSpark {
  pool_address: string;
  dex_id: string;
  base_mint: string;
  base_symbol: string;
  pool_name: string;
  coingecko_coin_id: string;
  asset_class: string;
  price_usd: number;
  reserve_usd: number;
  peak_reserve_usd: number;
  volume_24h_usd: number;
  status: string;
  gt_score: number;
  change_24h_pct: number;
  sparkline: number[];
  is_live?: boolean;
}

export interface TokenIntelResponse {
  mint: string;
  pool: PoolWithSpark;
  signal: {
    alpha_score: number;
    verdict: "STRONG_BUY" | "ACCUMULATE" | "WATCH" | "AVOID_TRAP";
    top10_concentration_pct: number;
    buy_pressure_pct: number;
    buy_volume_usd: number;
    sell_volume_usd: number;
    max_safe_order_usd: number;
    action_reasons: string[];
  };
  top_holders: {
    rank: number;
    address: string;
    label?: string;
    amount: number;
    percentage: number;
    value_usd: number;
  }[];
  top_traders: {
    address: string;
    realized_pnl_usd: number;
    avg_buy_usd: number;
    avg_sell_usd: number;
    buy_count: number;
    sell_count: number;
  }[];
  recent_trades: {
    timestamp: string;
    pool_dex: string;
    tx_hash: string;
    wallet: string;
    kind: string;
    volume_usd: number;
  }[];
  on_chain_safety: MintSafety;
  data?: {
    price_is_live: boolean;
    refreshed_at: string | null;
    snapshot_at: string;
  };
}

export interface TrendingCoin {
  id: string;
  name: string;
  symbol: string;
  thumb: string;
  market_cap_rank: number;
  price_usd: number;
  change_24h_pct: number;
}

export async function fetchTrending(): Promise<{
  coins: TrendingCoin[];
  updated_at: string;
}> {
  const res = await fetch(`${API_BASE}/api/v1/trending`);
  if (!res.ok) throw new Error(`Trending HTTP ${res.status}`);
  return res.json();
}

export async function fetchTokenIntel(mint: string): Promise<TokenIntelResponse> {
  const res = await fetch(`${API_BASE}/api/v1/token/${encodeURIComponent(mint)}/intel`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Intel HTTP ${res.status}`);
  return data;
}

export async function fetchPools(cohort = "all"): Promise<{
  count: number;
  pools: PoolWithSpark[];
  data?: { live_pools: number; refreshed_at: string | null; snapshot_at: string; mode: string };
}> {
  const res = await fetch(`${API_BASE}/api/v1/pools?cohort=${encodeURIComponent(cohort)}`);
  if (!res.ok) throw new Error(`Pools HTTP ${res.status}`);
  return res.json();
}

export async function runBacktest(payload: {
  strategy: string;
  cohort: string;
  trade_size_usd: number;
  entry_return_pct: number;
  hold_hours: number;
}): Promise<BacktestComparison> {
  const res = await fetch(`${API_BASE}/api/v1/backtest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Backtest HTTP ${res.status}`);
  return res.json();
}

export async function fetchBasis(tradeUSD: number): Promise<BasisResponse> {
  const res = await fetch(`${API_BASE}/api/v1/basis?trade_usd=${encodeURIComponent(tradeUSD)}`);
  if (!res.ok) throw new Error(`Basis HTTP ${res.status}`);
  return res.json();
}

export async function fetchTelemetry(): Promise<TelemetryData> {
  const res = await fetch(`${API_BASE}/api/v1/telemetry`);
  if (!res.ok) throw new Error(`Telemetry HTTP ${res.status}`);
  return res.json();
}

export async function triggerLiveSync(): Promise<{
  ok: boolean;
  live_pools_refreshed: number;
  cohort_pools: number;
  cohort_candles: number;
  mints_verified_on_chain: number;
  high_risk_mints: number;
  synced_at: string;
}> {
  const res = await fetch(`${API_BASE}/api/v1/sync`, { method: "POST" });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Sync HTTP ${res.status}`);
  return data;
}

export async function fetchWalletRisk(address: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/api/v1/wallet/${encodeURIComponent(address)}/risk`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Wallet HTTP ${res.status}`);
  return data;
}

export async function requestJupiterSwapTx(params: {
  user_public_key: string;
  output_mint: string;
  amount_base_units: number;
}): Promise<{ swap_transaction: string }> {
  const res = await fetch(`${API_BASE}/api/v1/solana/swap-tx`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Swap HTTP ${res.status}`);
  return data;
}
