CREATE DATABASE IF NOT EXISTS tailguard;

CREATE TABLE IF NOT EXISTS tailguard.pools_catalog (
    pool_address String,
    dex_id LowCardinality(String),
    base_mint String,
    quote_mint String,
    base_symbol String,
    pool_name String,
    coingecko_coin_id String,
    asset_class LowCardinality(String),
    pool_created_at DateTime,
    price_usd Float64,
    reserve_usd Float64,
    peak_reserve_usd Float64,
    volume_24h_usd Float64,
    status LowCardinality(String),
    gt_score Float64,
    updated_at DateTime
) ENGINE = ReplacingMergeTree(updated_at)
ORDER BY (pool_address);

CREATE TABLE IF NOT EXISTS tailguard.pool_ohlcv (
    pool_address String,
    ts DateTime,
    open Float64,
    high Float64,
    low Float64,
    close Float64,
    volume_usd Float64,
    estimated_reserve_usd Float64
) ENGINE = ReplacingMergeTree()
ORDER BY (pool_address, ts);

CREATE TABLE IF NOT EXISTS tailguard.basis_snapshots (
    ts DateTime,
    base_mint String,
    symbol String,
    solana_pool_address String,
    solana_dex LowCardinality(String),
    solana_price_usd Float64,
    ref_venue String,
    ref_price_usd Float64,
    gross_bps Float64,
    est_slippage_bps Float64,
    net_bps Float64,
    reserve_usd Float64,
    mint_authority_safe UInt8,
    freeze_authority_safe UInt8
) ENGINE = MergeTree()
ORDER BY (symbol, ts)
TTL ts + INTERVAL 7 DAY;
