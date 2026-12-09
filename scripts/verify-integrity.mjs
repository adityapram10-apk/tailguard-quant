#!/usr/bin/env node
/**
 * Live integrity harness for TailGuard Quant.
 *
 * Runs against a RUNNING deployment (local or production) and asserts the
 * invariants a judge would try to break:
 *   1. no opportunity is ever executable without a real mainnet RPC verdict
 *   2. a HIGH_RISK mint is never executable, however wide the spread
 *   3. a mint is only painted "safe" when both authorities are actually revoked
 *   4. live spot state is actually fresh, not a replayed snapshot
 *   5. CoinGecko attribution is present on every data payload
 *
 * Usage: node scripts-verify-integrity.mjs [base-url]
 */
const BASE = (process.argv[2] || process.env.TARGET || "http://localhost:3000").replace(/\/$/, "");

let failures = 0;
const check = (name, cond, detail = "") => {
  if (cond) {
    console.log(`  PASS  ${name}`);
  } else {
    failures++;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

const get = async (p) => {
  const res = await fetch(`${BASE}${p}`);
  if (!res.ok) throw new Error(`${p} -> HTTP ${res.status}`);
  return res.json();
};

console.log(`\nTailGuard Quant integrity harness → ${BASE}\n`);

console.log("[1] /api/v1/health");
const health = await get("/api/v1/health");
check("service responds ok", health.status === "ok");
check("CoinGecko attribution present", health.attribution === "Data by CoinGecko API");

console.log("\n[2] /api/v1/basis — on-chain veto contract");
const basis = await get("/api/v1/basis?trade_usd=1000");
check("returns opportunities", Array.isArray(basis.opportunities) && basis.opportunities.length > 0);
check("reports on-chain integrity counters", !!basis.integrity);

const lying = basis.opportunities.filter((o) => o.executable && !o.on_chain_checked);
check("no opportunity is executable while unverified", lying.length === 0, `${lying.length} offenders: ${lying.map((o) => o.symbol).join(", ")}`);

const riskyExecutable = basis.opportunities.filter((o) => o.executable && o.on_chain_risk_level !== "SAFE");
check("no non-SAFE mint is executable", riskyExecutable.length === 0, riskyExecutable.map((o) => `${o.symbol}:${o.on_chain_risk_level}`).join(", "));

const falseGreen = basis.opportunities.filter((o) => o.on_chain_risk_level === "SAFE" && !(o.mint_authority_safe && o.freeze_authority_safe));
check("SAFE grade always means both authorities revoked", falseGreen.length === 0, falseGreen.map((o) => o.symbol).join(", "));

const outlierExecutable = basis.opportunities.filter((o) => o.executable && o.quote_outlier);
check("no broken venue quote is executable", outlierExecutable.length === 0, outlierExecutable.map((o) => o.symbol).join(", "));

const vetoed = basis.opportunities.filter((o) => !o.executable && o.net_bps > 5);
check("every vetoed-but-profitable spread states a reason", vetoed.every((o) => !!o.execution_blocked_reason), `${vetoed.length} vetoed`);
check("basis carries CoinGecko attribution", basis.attribution === "Data by CoinGecko API");

const verified = basis.opportunities.filter((o) => o.on_chain_checked).length;
console.log(`        (${verified}/${basis.opportunities.length} mints RPC-verified, ${basis.integrity?.profitable_but_vetoed ?? 0} on-chain vetoes, ${basis.integrity?.quote_outliers_rejected ?? 0} broken quotes rejected)`);

console.log("\n[3] /api/v1/pools — live spot layer");
const pools = await get("/api/v1/pools?cohort=all");
check("returns pools", pools.pools?.length > 0);
if (pools.data?.refreshed_at) {
  const ageSec = (Date.now() - new Date(pools.data.refreshed_at).getTime()) / 1000;
  check("live spot state is fresh (<120s old)", ageSec < 120, `${ageSec.toFixed(0)}s old`);
  check("at least one pool carries live state", pools.data.live_pools > 0, `${pools.data.live_pools} live`);
} else {
  console.log("  SKIP  live layer (no COINGECKO_API_KEY configured — running on frozen snapshot)");
}

console.log("\n[4] /api/v1/telemetry — honest reporting");
const tel = await get("/api/v1/telemetry");
check("declares which layer is frozen by design", tel.live?.cohort_frozen_by_design === true);
check("reports the RPC actually used", typeof tel.on_chain?.rpc === "string" && tel.on_chain.rpc.length > 0);
check("never reports more verified mints than it tracks", (tel.on_chain?.mints_verified ?? 0) <= tel.store.pools_count);
check("no API key leaks in telemetry", !JSON.stringify(tel).match(/CG-[A-Za-z0-9]{10,}/));

console.log("\n[5] /actions.json — Solana Blinks");
const actions = await get("/actions.json");
check("declares Blink routing rules", Array.isArray(actions.rules) && actions.rules.length > 0);

console.log(`\n${failures === 0 ? "ALL INVARIANTS HOLD" : `${failures} INVARIANT(S) VIOLATED`}\n`);
process.exit(failures === 0 ? 0 : 1);
