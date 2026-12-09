import test from "node:test";
import assert from "node:assert/strict";
import { parseMintAccount, unverifiedSafety } from "../lib/server-engine.ts";

const AT = "2026-12-09T00:00:00.000Z";
const SPL = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const T22 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

function mintAccount({ owner = SPL, mintAuthority = null, freezeAuthority = null, extensions = [] } = {}) {
  return {
    owner,
    data: {
      parsed: {
        type: "mint",
        info: { decimals: 9, supply: "1000", mintAuthority, freezeAuthority, extensions: extensions.map((e) => ({ extension: e })) },
      },
    },
  };
}

test("a fully revoked SPL mint is the only thing ever graded SAFE", () => {
  const r = parseMintAccount("MINT", mintAccount(), AT);
  assert.equal(r.checked, true);
  assert.equal(r.risk_level, "SAFE");
  assert.equal(r.mint_authority_safe, true);
  assert.equal(r.freeze_authority_safe, true);
  assert.equal(r.token_program, "spl-token");
});

test("a live mint authority alone downgrades to CAUTION", () => {
  const r = parseMintAccount("MINT", mintAccount({ mintAuthority: "AuthorityPubkey1111111111111111111111111111" }), AT);
  assert.equal(r.risk_level, "CAUTION");
  assert.equal(r.mint_authority_safe, false);
  assert.ok(r.risk_reasons.some((x) => /Mint authority still live/.test(x)));
});

test("mint AND freeze authority together is HIGH_RISK", () => {
  const r = parseMintAccount(
    "MINT",
    mintAccount({ mintAuthority: "A11111111111111111111111111111111111111111", freezeAuthority: "F1111111111111111111111111111111111111111" }),
    AT
  );
  assert.equal(r.risk_level, "HIGH_RISK");
});

test("Token-2022 permanent delegate is HIGH_RISK even with every authority revoked", () => {
  const r = parseMintAccount("MINT", mintAccount({ owner: T22, extensions: ["metadataPointer", "permanentDelegate"] }), AT);
  assert.equal(r.token_program, "token-2022");
  assert.equal(r.risk_level, "HIGH_RISK");
  assert.deepEqual(r.risky_extensions, ["permanentDelegate"]);
  assert.ok(r.risk_reasons.some((x) => /move or burn tokens from ANY wallet/.test(x)));
});

test("transfer hook and pausable config are both treated as issuer control", () => {
  const r = parseMintAccount("MINT", mintAccount({ owner: T22, extensions: ["transferHook", "pausableConfig"] }), AT);
  assert.equal(r.risk_level, "HIGH_RISK");
  assert.deepEqual(r.risky_extensions.sort(), ["pausableConfig", "transferHook"]);
});

test("harmless Token-2022 extensions do not raise a false alarm", () => {
  const r = parseMintAccount("MINT", mintAccount({ owner: T22, extensions: ["metadataPointer", "tokenMetadata"] }), AT);
  assert.equal(r.risk_level, "SAFE");
  assert.deepEqual(r.risky_extensions, []);
});

test("an absent or unparsable account fails CLOSED, never green", () => {
  for (const acc of [null, { owner: SPL, data: { parsed: { type: "account", info: {} } } }]) {
    const r = parseMintAccount("MINT", acc, AT);
    assert.equal(r.checked, false);
    assert.equal(r.risk_level, "UNVERIFIED");
    assert.equal(r.mint_authority_safe, false, "unverified must never be reported as safe");
    assert.equal(r.freeze_authority_safe, false);
  }
});

test("unverifiedSafety is the fail-closed default", () => {
  const r = unverifiedSafety("MINT");
  assert.equal(r.checked, false);
  assert.equal(r.risk_level, "UNVERIFIED");
  assert.equal(r.mint_authority_safe, false);
  assert.equal(r.verified_at, null);
});
