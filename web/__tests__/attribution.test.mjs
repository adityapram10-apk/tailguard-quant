import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const webRoot = path.resolve(process.cwd(), "web");

test("mandatory CoinGecko API attribution exists and no secret env var leaks in frontend", () => {
  const badgePath = path.join(webRoot, "components", "CoinGeckoBadge.tsx");
  assert.ok(fs.existsSync(badgePath), "CoinGeckoBadge.tsx must exist");
  const badge = fs.readFileSync(badgePath, "utf8");
  assert.match(badge, /Data by CoinGecko API/, "must display Data by CoinGecko API");
  assert.match(badge, /https:\/\/www\.coingecko\.com\/en\/api/, "must link to CoinGecko API URL");

  const filesToScan = [
    path.join(webRoot, "app", "page.tsx"),
    path.join(webRoot, "lib", "api.ts"),
    badgePath,
  ];
  for (const f of filesToScan) {
    assert.ok(fs.existsSync(f), `expected file ${f}`);
    const content = fs.readFileSync(f, "utf8");
    assert.doesNotMatch(content, /COINGECKO_API_KEY|CG_PRO_API_KEY|x-cg-pro-api-key/i, `frontend file ${f} must never reference API key`);
    assert.doesNotMatch(content, /\balert\s*\(/, `frontend file ${f} must use custom modals instead of native browser alert()`);
  }
});
