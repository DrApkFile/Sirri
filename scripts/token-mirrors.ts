// Solana token mirrors and one bar (task 23, steps 3-4), through a running Sirri server's own
// routes, so the check is exactly the one the app runs and no key is needed here.
//   npm run mirror:tokens                    read-only: checks every stocked mirror (xStocks and
//                                            token mirrors) and every token pick against Sirri's
//                                            bar; writes evidence/mirror-bar.json
//   npm run mirror:tokens -- --run           also asks the dealer to make the test mirrors of the
//                                            first three picks that pass (at least one DeFi);
//                                            writes evidence/token-mirrors.json
//   --base-url <site>                        default https://sirri-ivory.vercel.app
// Making a mirror spends the dealer's devnet SOL and is rate-limited to 3 an hour by the server
// (D13); a pick that fails the bar is never made. Prints and stores public facts only.
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { TEST_MIRRORS } from "../src/lib/dealer/inventory";
import { TOKEN_MIRRORS_WANTED, TOKEN_PICKS, choosePicks } from "../src/lib/dealer/tokenPicks";

const { values } = parseArgs({ options: { run: { type: "boolean" }, "base-url": { type: "string" } } });
const base = (values["base-url"] ?? "https://sirri-ivory.vercel.app").replace(/\/$/, "");
const run = values.run === true;

const Check = z.object({ id: z.string(), result: z.enum(["pass", "fail", "warn"]), text: z.string() });
const BarReply = z.object({ bar: z.object({ pass: z.boolean(), checks: z.array(Check) }), symbol: z.string().nullable(), stocked: z.string().nullable() });
const Mirror = z.object({ symbol: z.string(), name: z.string(), devnetMint: z.string(), pricedBy: z.object({ mainnetMint: z.string() }) }).passthrough();
const Mirrors = z.object({ mirrors: z.array(Mirror) });
const Made = z.object({ mirror: Mirror, made: z.boolean() });

async function getJson(path: string, init?: RequestInit): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${base}${path}`, init);
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null; // no JSON: reported with the status
  }
  return { status: res.status, json };
}

type BarRow = { readonly label: string; readonly kind: "stock" | "token mirror" | "pick"; readonly mainnetMint: string; readonly pass: boolean | null; readonly failed: string[]; readonly warnings: string[]; readonly error?: string };

async function bar(label: string, kind: BarRow["kind"], mainnetMint: string): Promise<BarRow> {
  const r = await getJson(`/api/dealer/bar?mint=${mainnetMint}`);
  const parsed = BarReply.safeParse(r.json);
  if (r.status !== 200 || !parsed.success) return { label, kind, mainnetMint, pass: null, failed: [], warnings: [], error: `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 200)}` };
  const checks = parsed.data.bar.checks;
  return { label, kind, mainnetMint, pass: parsed.data.bar.pass, failed: checks.filter((c) => c.result === "fail").map((c) => c.text), warnings: checks.filter((c) => c.result === "warn").map((c) => c.text) };
}

const show = (r: BarRow) => {
  const head = r.pass === null ? "UNREAD" : r.pass ? "PASS" : "FAIL";
  console.log(`${head.padEnd(6)} ${r.kind.padEnd(12)} ${r.label}`);
  for (const t of r.failed) console.log(`         ✗ ${t}`);
  for (const t of r.warnings) console.log(`         ! ${t}`);
  if (r.error !== undefined) console.log(`         ${r.error}`);
};

console.log(`mirror:tokens ${run ? "RUN" : "read-only"} · ${base}\n`);
const listed = await getJson("/api/dealer/mirrors");
const onDemand = Mirrors.safeParse(listed.json);
if (!onDemand.success) console.log(`Couldn't read the server's token mirrors (HTTP ${listed.status}); checking the xStocks and the picks only.\n`);
const rows: BarRow[] = [];
for (const m of TEST_MIRRORS) rows.push(await bar(m.symbol, "stock", m.pricedBy.mainnetMint));
for (const m of onDemand.success ? onDemand.data.mirrors : []) rows.push(await bar(m.symbol, "token mirror", m.pricedBy.mainnetMint));
for (const p of TOKEN_PICKS) rows.push(await bar(`${p.symbol} (${p.name})${p.defi ? ", DeFi" : ""}`, "pick", p.mainnetMint));
rows.forEach(show);
writeFileSync("evidence/mirror-bar.json", `${JSON.stringify({ test: "mirror-bar", server: base, checkedAt: new Date().toISOString(), rows }, null, 2)}\n`);
console.log("\nWrote evidence/mirror-bar.json. The Buy sheet offers only the mirrors marked PASS.");

if (!run) {
  console.log("Read-only: nothing was made. Add --run to have the dealer make the token mirrors.");
  process.exit(0);
}
const passed = new Set(rows.filter((r) => r.kind === "pick" && r.pass === true).map((r) => r.mainnetMint));
const chosen = choosePicks(passed);
if (chosen === undefined) {
  console.error(`\nRefused: fewer than ${TOKEN_MIRRORS_WANTED} picks pass the bar, or none of them is DeFi. Nothing was made.`);
  process.exit(1);
}
const made: { symbol: string; mainnetMint: string; status: number; devnetMint?: string; newlyMade?: boolean; error?: string }[] = [];
for (const p of chosen) {
  console.log(`\nAsking the dealer for the test mirror of ${p.symbol} (up to a few minutes)…`);
  const r = await getJson("/api/dealer/mirrors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mainnetMint: p.mainnetMint }) });
  const ok = Made.safeParse(r.json);
  if (r.status === 200 && ok.success) {
    made.push({ symbol: p.symbol, mainnetMint: p.mainnetMint, status: r.status, devnetMint: ok.data.mirror.devnetMint, newlyMade: ok.data.made });
    console.log(`   ${ok.data.made ? "made" : "already stocked"}: ${ok.data.mirror.name}, devnet mint ${ok.data.mirror.devnetMint}`);
  } else {
    made.push({ symbol: p.symbol, mainnetMint: p.mainnetMint, status: r.status, error: JSON.stringify(r.json).slice(0, 300) });
    console.log(`   refused (HTTP ${r.status}): ${JSON.stringify(r.json).slice(0, 300)}`);
  }
}
writeFileSync("evidence/token-mirrors.json", `${JSON.stringify({ test: "token-mirrors", class: "real (devnet)", server: base, at: new Date().toISOString(), made }, null, 2)}\n`);
console.log("\nWrote evidence/token-mirrors.json.");
process.exit(made.every((m) => m.devnetMint !== undefined) ? 0 : 1);
