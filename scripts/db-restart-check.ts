// The restart test against the real Neon database: one Node process writes an open buy (quote,
// attached price, issued settlement, single-use marks) and a share through the real routes and
// stores, a second process reads them back. Runs in its own table (sirri_state_check), dropped
// afterwards, so the app's records are never touched.
//   npm run db:restart-check
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { neonClient } from "../src/lib/store/persist";
import { dropCheckTable, migrate } from "../src/lib/store/migrations";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (url === undefined || url === "") {
  console.error("DATABASE_URL is not set (.env.local or the shell).");
  process.exit(2);
}
const TABLE = "sirri_state_check";
const MULTISIG = "AqF5gAGgT6juFdvmgoVNRYRdVPvNAUngiuktAtyH2bzL";
const LEDGER_ID = "L".repeat(43);
const sql = await neonClient(url);

function serverProcess(mode: "write" | "read"): unknown {
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: url, SIRRI_STATE_TABLE: TABLE };
  delete env.SIRRI_STORE;
  const out = execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/scripts/restart-child.ts", mode, LEDGER_ID, MULTISIG], { env, encoding: "utf8" });
  const last = out.trim().split("\n").at(-1);
  if (last === undefined) throw new Error("the child printed nothing");
  return JSON.parse(last) as unknown;
}

const expected = {
  shares: { entries: [{ iv: "AAAAAAAAAAAAAAAA", ct: "c2hhcmUtb25l" }], durable: true },
  attachedStatus: 200,
  issued: { member: "AtQpGGfHydjU877goX2fAexeDTKQYj3a1xeakgDwxrGV", transaction: "AQID", lastValidBlockHeight: "518000000" },
  quoteUsed: true,
  quoteBound: true,
  filled: true,
  claimAgain: false,
};

await dropCheckTable(sql, TABLE);
await migrate(sql, TABLE);
let ok = false;
try {
  const wrote = serverProcess("write");
  const after = serverProcess("read") as Record<string, unknown>;
  const attached = after.attached as { quote?: { assetUnits?: unknown; payUnits?: unknown }; boundAtSec?: unknown } | undefined;
  const checks: [string, boolean][] = [
    ["first process wrote", isDeepStrictEqual(wrote, { wrote: true })],
    ...Object.entries(expected).map(([k, v]): [string, boolean] => [k, isDeepStrictEqual(k === "shares" ? { entries: (after.shares as { entries?: unknown }).entries, durable: (after.shares as { durable?: unknown }).durable } : after[k], v)]),
    ["attached price exact", attached?.quote?.assetUnits === "2775" && attached.quote.payUnits === "33000000" && attached.boundAtSec === 1_900_000_100],
  ];
  for (const [name, pass] of checks) console.log(`${pass ? "PASS" : "FAIL"}  ${name}`);
  ok = checks.every(([, pass]) => pass);
} finally {
  await dropCheckTable(sql, TABLE);
}
console.log(ok ? "Neon restart check: PASS" : "Neon restart check: FAIL");
process.exit(ok ? 0 : 1);
