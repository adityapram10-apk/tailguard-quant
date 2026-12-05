export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8080";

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
  mint_authority_safe: boolean;
  freeze_authority_safe: boolean;
  on_chain_checked: boolean;
  executable: boolean;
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
  last_sync: string;
  endpoints_used: string[];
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

export async function fetchBasis(tradeUSD: number): Promise<{
  trade_size_usd: number;
  count: number;
  opportunities: BasisOpportunity[];
}> {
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
  synced_pools: number;
  synced_candles: number;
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
