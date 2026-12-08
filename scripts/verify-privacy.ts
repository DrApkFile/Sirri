// A09: does a transaction name a token mint, or change any token balance?
//   npm run verify:privacy -- <signature> [mint-to-look-for ...]
// Writes evidence/a09-<signature-prefix>.json. Needs HELIUS_API_KEY (.env.local or the shell).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { z } from "zod";

const Reply = z.object({
  result: z
    .object({
      slot: z.number(),
      transaction: z.object({ message: z.object({ accountKeys: z.array(z.string()) }) }),
      meta: z.object({
        err: z.unknown(),
        loadedAddresses: z.object({ writable: z.array(z.string()), readonly: z.array(z.string()) }).optional(),
        preTokenBalances: z.array(z.object({ mint: z.string() })).optional(),
        postTokenBalances: z.array(z.object({ mint: z.string() })).optional(),
      }),
    })
    .nullable(),
});

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const [signature, ...mints] = process.argv.slice(2);
const key = process.env.HELIUS_API_KEY;
const network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";
if (signature === undefined || key === undefined || key === "") {
  console.error("usage: npm run verify:privacy -- <signature> [mint ...]   (needs HELIUS_API_KEY in .env.local)");
  process.exit(2);
}

const res = await fetch(`https://${network}.helius-rpc.com/?api-key=${key}`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }] }),
});
const parsed = Reply.safeParse(await res.json());
if (!parsed.success || parsed.data.result === null) {
  console.error(`Could not read ${signature} (HTTP ${res.status}). Verdict: UNKNOWN`);
  process.exit(1);
}
const r = parsed.data.result;
const accounts = [...r.transaction.message.accountKeys, ...(r.meta.loadedAddresses?.writable ?? []), ...(r.meta.loadedAddresses?.readonly ?? [])];
const tokenBalanceEntries = (r.meta.preTokenBalances ?? []).length + (r.meta.postTokenBalances ?? []).length;
const mintsNamed = mints.filter((m) => accounts.includes(m));
const verdict = tokenBalanceEntries === 0 && mintsNamed.length === 0 ? "PASS" : "FAIL";
const record = { test: "A09", signature, network, slot: r.slot, checkedAt: new Date().toISOString(), accounts: accounts.length, tokenBalanceEntries, mintsLookedFor: mints, mintsNamed, verdict };
mkdirSync("evidence", { recursive: true });
const file = `evidence/a09-${signature.slice(0, 12)}.json`;
writeFileSync(file, JSON.stringify(record, null, 2));
console.log(`${verdict}: ${tokenBalanceEntries} token-balance entries, mints named: ${mintsNamed.length === 0 ? "none" : mintsNamed.join(", ")}\n  ${file}`);
process.exit(verdict === "PASS" ? 0 : 1);
