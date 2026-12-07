// Diagnostic: call the Rings indexer directly (devnet and mainnet) and print the HTTP
// status and reply, to see why the SDK's wallet sync was refused (CLIENT_INDEXER).
import { env } from "./common.js";
import { readFileSync, existsSync } from "node:fs";

// Current endpoints (helius.dev/docs/privacy/endpoints): <rpc host>/v1/spr/{method}?api-key=KEY
const urls = {
  devnet: process.env.RINGS_INDEXER_DEVNET || "https://devnet.helius-rpc.com/v1/spr",
  mainnet: process.env.RINGS_INDEXER_MAINNET || "https://mainnet.helius-rpc.com/v1/spr",
};
// A real devnet deposit from T1, if available, so the request is meaningful.
let signature = "1111111111111111111111111111111111111111111111111111111111111111";
if (existsSync("evidence/t1-vault-private-treasury.json")) {
  const t1 = readFileSync("evidence/t1-vault-private-treasury.json", "utf8");
  const m = t1.match(/deposited[^}]*solscan\.io\/tx\/([1-9A-HJ-NP-Za-km-z]{60,90})/);
  if (m) signature = m[1]!;
}
const key = env("HELIUS_API_KEY");
for (const [net, base] of Object.entries(urls)) {
  for (const method of ["getShieldedTransactionsBySignature", "getShieldedTransactionsByTags"]) {
    for (const withKey of [true, false]) {
      const url = `${base.replace(/\/+$/, "")}/${method}${withKey ? `?api-key=${key}` : ""}`;
      const params = method.endsWith("Signature") ? { signature } : { tags: [] };
      try {
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: "diag", method, params }) });
        const body = (await res.text()).replace(key, "<key>").slice(0, 300);
        console.log(`${net.padEnd(7)} ${method.padEnd(36)} key=${withKey ? "yes" : "no "}  HTTP ${res.status}  ${body}`);
      } catch (e) {
        console.log(`${net.padEnd(7)} ${method.padEnd(36)} key=${withKey ? "yes" : "no "}  NETWORK ERROR ${(e as Error).message}`);
      }
    }
  }
}
