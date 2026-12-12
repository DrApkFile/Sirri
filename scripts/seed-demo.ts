// Real demo activity on devnet (task 18 step 6): five demo clubs made through the app's own code.
//   npm run seed:demo -- --funder <keypair.json>            dry run: checks and cost, sends nothing
//   npm run seed:demo -- --funder <keypair.json> --run      funds the wallets and runs the steps due
// Options: --funding-sent <signature> (a funding transfer an earlier run sent but didn't record;
// checked on chain and recorded if it landed; repeatable), --origin <url> (default the deployed site), --days <1-7> (spread over days; rerun each
// day), --gap-min <minutes between steps> (default 3), --wallets <dir> (default ~/.sirri-demo-wallets).
// Devnet only. Resumable: a rerun continues from the state file and never repeats a sent step.
// A buy runs as one unit (propose and attach at once, then its approvals and completion), so its
// price is attached within the quote's 5 minutes and settled within the dealer's 30. A buy whose
// price ran out anyway (an older run, a long pause) is ended with the members' votes and proposed
// again with a new price on the next run; the funder first sends its proposer that extra proposal's cost.
// Writes evidence/seed-demo.json with every signature. Never writes rows to the database directly.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Keypair } from "@solana/web3.js";
import { DEMO_OPERATOR } from "../src/lib/demo/operator";
import { installBrowserShim, keyWallet, type KeyWallet } from "./lib/seedDemo/browserShim";
import { checkClubFunds, DEMO_CLUBS, estimateCost, nextStep, planSteps, seedDay, WALLETS, type WalletName } from "./lib/seedDemo/plan";
import { emptyFunding, fundWallet, transferToWallet } from "./lib/seedDemo/funding";
import { insideRepo, loadState, REPO, saveState, solscan, solscanAccount, writeEvidence, type SeedState } from "./lib/seedDemo/state";
import { readDealer } from "./lib/dealerRead";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
/** Live run 3's club: a known 2-member Squads multisig, read for the account size (rent). */
const REFERENCE_MULTISIG = "4SMqm7SRtV8aFYy8XAaUxDFu7vWLX4cdHgw5rw12Z5jw";
const MEMBER_BYTES = 33; // Squads v4: key (32) + permissions (1)
const LAMPORTS = 1_000_000_000;
const QUIET_AFTER = new Set(["pay", "buy-propose"]); // the next step (record, attach) follows at once

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const sol = (lamports: bigint) => `${(Number(lamports) / LAMPORTS).toFixed(4)} SOL`;
const fail: (why: string) => never = (why) => {
  console.error(`Refused: ${why}`);
  process.exit(2);
};

if (existsSync(join(REPO, ".env.local"))) process.loadEnvFile(join(REPO, ".env.local"));
if (process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK !== "devnet") fail("NEXT_PUBLIC_SOLANA_RINGS_NETWORK must be devnet. seed:demo never runs on mainnet.");
const origin = opt("origin") ?? "https://sirri-ivory.vercel.app";
const run = flag("run");
const days = Number(opt("days") ?? "1");
const gapMin = Number(opt("gap-min") ?? "3");
if (!Number.isInteger(days) || days < 1 || days > 7) fail("--days must be 1 to 7");
if (!(gapMin >= 0 && gapMin <= 120)) fail("--gap-min must be 0 to 120");
const walletDir = resolve(opt("wallets") ?? join(homedir(), ".sirri-demo-wallets"));
const funderPath = opt("funder");
if (insideRepo(walletDir)) fail("the wallets folder must be outside the repo");
if (funderPath !== undefined && insideRepo(funderPath)) fail("the funder key must be outside the repo");

// ---- wallets (new test keypairs, owner-only files outside the repo) ----
mkdirSync(walletDir, { recursive: true, mode: 0o700 });
const readKey = (path: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]));
const wallets = Object.fromEntries(
  WALLETS.map((name) => {
    const path = join(walletDir, `${name}.json`);
    if (!existsSync(path)) writeFileSync(path, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600, flag: "wx" });
    return [name, keyWallet(readKey(path))];
  }),
) as Record<WalletName, KeyWallet>;
if (wallets.operator.address !== DEMO_OPERATOR) fail(`${walletDir}/operator.json is not the demo operator in src/lib/demo/operator.ts, so the clubs wouldn't be labelled`);

installBrowserShim(origin);
const { browserConnection } = await import("../src/lib/solana/browser");
const { fetchPrices, SOL_KEY } = await import("../src/lib/club/snapshot");
const { apiFetch } = await import("../src/lib/club/apiFetch");
const { CATEGORIES_PATH } = await import("../src/lib/coingecko/themes");
const { baseForMicroUsd, valueMicroUsd } = await import("../src/core/money");
const { TEST_MIRRORS } = await import("../src/lib/dealer/inventory");
const multisig = await import("@sqds/multisig");
const { PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } = await import("@solana/web3.js");
const bs58 = (await import("bs58")).default;

const problems: string[] = [];
const connection = browserConnection(origin);

// ---- devnet only ----
const status = (await (await fetch(`${origin}/api/status`)).json()) as { network?: unknown };
if (status.network !== "devnet") fail(`${origin} says its network is ${String(status.network)}, not devnet`);
const genesis = await connection.getGenesisHash();
if (genesis !== DEVNET_GENESIS) fail(`the chain behind ${origin} isn't devnet (genesis ${genesis})`);

// ---- prices and themes, through the app's own CoinGecko calls ----
const prices = await fetchPrices([]);
const solPrice = prices.get(SOL_KEY);
const mirror = TEST_MIRRORS[0];
const mirrorPrice = mirror === undefined ? undefined : prices.get(mirror.devnetMint);
if (solPrice?.kind !== "priced" || mirrorPrice?.kind !== "priced" || mirror === undefined) fail("no CoinGecko price for SOL or the test mirror right now; try again later");
const solMicroUsd = valueMicroUsd(BigInt(LAMPORTS), 9, solPrice.usd);
const unitsPerBuy = baseForMicroUsd(1_000_000n, mirror.decimals, mirrorPrice.usd);
const spreadBps = BigInt(process.env.DEALER_SPREAD_BPS ?? "50");
const cats = await apiFetch(`/api/cg${CATEGORIES_PATH}`, { method: "GET" }, []);
// Every category id CoinGecko lists, with or without a market cap today (Solana Ecosystem has none).
const catJson: unknown = cats.ok ? await cats.json() : [];
const known = new Set(Array.isArray(catJson) ? catJson.flatMap((c: unknown) => (typeof c === "object" && c !== null && "id" in c && typeof c.id === "string" ? [c.id] : [])) : []);
for (const c of DEMO_CLUBS) {
  if (!known.has(c.theme)) problems.push(`${c.name}: theme "${c.theme}" isn't a CoinGecko category${cats.ok ? "" : " (categories unreadable)"}`);
  const funds = checkClubFunds(c, solMicroUsd, spreadBps);
  if (!funds.ok) problems.push(funds.reason);
}

// ---- cost ----
const ref = await connection.getAccountInfo(new PublicKey(REFERENCE_MULTISIG), "confirmed");
if (ref === null) fail("couldn't read the reference multisig for its size");
const refMembers = multisig.accounts.Multisig.fromAccountInfo(ref)[0].members.length;
const [configPda] = multisig.getProgramConfigPda({});
const creationFee = BigInt((await multisig.accounts.ProgramConfig.fromAccountAddress(connection, configPda)).multisigCreationFee.toString());
const rents = new Map<number, bigint>();
for (const n of [2, 3, 4]) rents.set(n, BigInt(await connection.getMinimumBalanceForRentExemption(ref.data.length + (n - refMembers) * MEMBER_BYTES)) + creationFee);
const estimate = estimateCost(DEMO_CLUBS, (n) => rents.get(n) ?? fail(`no rent for ${n} members`), unitsPerBuy);
// The state file (read here so the dry run shows what a rerun would send; written only with --run).
const statePath = join(walletDir, "state.json");
const saved = loadState(statePath);
const balances = Object.fromEntries(await Promise.all(WALLETS.map(async (w) => [w, BigInt(await connection.getBalance(wallets[w].keypair.publicKey, "confirmed"))] as const))) as Record<WalletName, bigint>;
// Funding is checked once, before the first step: a wallet marked complete is never topped up again.
const shortfall = (w: WalletName) => (saved?.funded[w]?.complete !== true && estimate.perWallet[w] > balances[w] ? estimate.perWallet[w] - balances[w] : 0n);
const toSend = WALLETS.reduce((a, w) => a + shortfall(w), 0n);

const funder = funderPath === undefined ? undefined : readKey(funderPath);
const funderBalance = funder === undefined ? undefined : BigInt(await connection.getBalance(funder.publicKey, "confirmed"));
if (funder === undefined) problems.push("no --funder <keypair.json> given");
else if (funderBalance !== undefined && funderBalance < toSend + 50_000n) problems.push(`the funder has ${sol(funderBalance)}; it needs ${sol(toSend + 50_000n)}`);

// ---- dealer ----
const dealer = await readDealer();
if ("error" in dealer) problems.push(`dealer unreadable: ${dealer.error}`);
else {
  if (!dealer.registered) problems.push("the dealer isn't registered with Rings");
  if (dealer.publicLamports < estimate.dealerPublic) problems.push(`the dealer's public SOL (${sol(dealer.publicLamports)}) is below the ${sol(estimate.dealerPublic)} it needs`);
  const have = dealer.privateUnits.get(mirror.devnetMint) ?? 0n;
  if (have < estimate.dealerUnits) problems.push(`the dealer holds ${have} ${mirror.symbol} base units; the buys need ${estimate.dealerUnits}`);
}

const steps = planSteps(DEMO_CLUBS, days);
const buys = DEMO_CLUBS.reduce((a, c) => a + c.buys.length, 0);
console.log(`seed:demo ${run ? "RUN" : "dry run (nothing is sent)"} · devnet (genesis checked) · server ${origin}`);
console.log(`prices by CoinGecko: SOL $${(Number(solMicroUsd) / 1e6).toFixed(2)}, ${mirror.symbol} (test mirror) ~${unitsPerBuy} base units per $1; dealer spread ${spreadBps} bps`);
console.log(`\n${DEMO_CLUBS.length} demo clubs, ${steps.length} steps, ${buys} buys of $1, 1 cash-out, every club listed on /community:`);
for (const c of DEMO_CLUBS) {
  const total = Object.values(c.contributions).reduce((a, b) => a + (b ?? 0n), 0n);
  console.log(`  ${c.id} ${c.name.padEnd(27)} ${c.theme.padEnd(27)} ${c.members.length} members (${c.members.join(", ")}), ${sol(total)} in, ${c.buys.length} buy(s)${c.cashOut ? ", cash-out" : ""}`);
}
console.log(`\nDevnet SOL needed (measured costs from live run 3 + rent read now + ${sol(3_000_000n)} headroom per wallet):`);
for (const w of WALLETS) console.log(`  ${w.padEnd(9)} ${wallets[w].address}  needs ${sol(estimate.perWallet[w])}, has ${sol(balances[w])}, to send ${sol(shortfall(w))}`);
console.log(`  of which contributions into the clubs: ${sol(estimate.contributions)}`);
console.log(`  TOTAL needed ${sol(estimate.total)} · to send now ${sol(toSend)}${funder === undefined ? "" : ` from funder ${funder.publicKey.toBase58()} (has ${sol(funderBalance ?? 0n)})`}`);
if (!("error" in dealer)) {
  console.log(`\nDealer ${dealer.address}: public ${sol(dealer.publicLamports)} (needs ~${sol(estimate.dealerPublic)} for ${DEMO_CLUBS.length} tables + fees), private ${mirror.symbol} ${dealer.privateUnits.get(mirror.devnetMint) ?? 0n} base units (needs ~${estimate.dealerUnits}), registered ${dealer.registered ? "yes" : "NO"}`);
}
const minutes = steps.filter((s) => !QUIET_AFTER.has(s.kind)).length * gapMin;
console.log(`\nTiming: ${gapMin} min between steps, about ${Math.round(minutes / 60)} h of waiting${days > 1 ? ` spread over ${days} days (rerun once a day)` : ""}, plus the steps themselves.`);
console.log(problems.length === 0 ? "\nAll checks pass." : `\nProblems:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
if (!run) {
  console.log("\nDry run: nothing was sent. Add --run to fund the wallets and start.");
  process.exit(0);
}
if (problems.length > 0) fail("fix the problems above first");
if (funder === undefined) fail("--funder is required");

// ---- run ----
const state: SeedState = saved ?? { version: 1, network: "devnet", origin, startedAtSec: Math.floor(Date.now() / 1000), days, clubs: {}, done: {}, started: {}, notes: {}, funded: {} };
if (state.origin !== origin) fail(`this seed started against ${state.origin}; rerun with --origin ${state.origin}`);
const save = () => saveState(statePath, state);
const commit = execSync("git rev-parse HEAD", { cwd: REPO, encoding: "utf8" }).trim();
const evidencePath = join(REPO, "evidence", "seed-demo.json");
const evidence = () =>
  writeEvidence(evidencePath, {
    test: "seed-demo",
    class: "real (devnet)",
    network: "devnet",
    origin,
    operator: DEMO_OPERATOR,
    commit,
    startedAt: new Date(state.startedAtSec * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
    clubs: DEMO_CLUBS.filter((c) => state.clubs[c.id] !== undefined).map((c) => {
      const s = state.clubs[c.id]!;
      return { id: c.id, name: c.name, theme: c.theme, multisig: s.multisig, vault: s.vault, members: c.members.map((m) => wallets[m].address), solscan: solscanAccount(s.multisig) };
    }),
    // Keys are a wallet name, or `<wallet>:topup:<buy>` for a top-up before a buy proposed again.
    funding: Object.entries(state.funded).flatMap(([w, f]) => f.transfers.map((t) => ({ wallet: wallets[w.split(":")[0] as WalletName].address, lamports: t.lamports, signature: t.signature, solscan: solscan(t.signature) }))),
    steps: steps
      .filter((s) => state.done[s.id] !== undefined)
      .map((s) => {
        const d = state.done[s.id]!;
        return { id: s.id, club: s.club, kind: s.kind, actor: wallets[s.actor].address, at: new Date(d.at * 1000).toISOString(), signatures: d.signatures, solscan: d.signatures.map(solscan) };
      })
      .sort((a, b) => a.at.localeCompare(b.at)),
    repriced: Object.entries(state.repriced ?? {}).map(([id, r]) => ({ id, at: new Date(r.at * 1000).toISOString(), replacedVote: r.replaced, newVote: r.index, signatures: r.signatures, solscan: r.signatures.map(solscan) })),
  });

// A transfer an earlier run sent without recording it (--funding-sent): recorded if the chain shows it landed.
const byAddress = new Map(WALLETS.map((w) => [wallets[w].address, w] as const));
for (const signature of args.flatMap((a, i) => (args[i - 1] === "--funding-sent" ? [a] : []))) {
  const tx = await connection.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const t = transferToWallet(tx, funder.publicKey.toBase58(), byAddress);
  if (t === undefined) {
    console.log(`--funding-sent ${signature}: not a landed transfer from the funder to a demo wallet${tx === null ? " (not on chain)" : ""}; ignored`);
    continue;
  }
  const rec = (state.funded[t.wallet] ??= emptyFunding());
  if (!rec.transfers.some((x) => x.signature === signature)) rec.transfers.push({ lamports: t.lamports.toString(), signature });
  save();
  console.log(`--funding-sent ${signature}: landed, ${sol(t.lamports)} to ${t.wallet}; recorded`);
}

const fundingDeps = (w: WalletName) => {
  const to = wallets[w].keypair.publicKey;
  return {
    rpc: connection,
    balance: async () => BigInt(await connection.getBalance(to, "confirmed")),
    sign: async (lamports: bigint) => {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const message = new TransactionMessage({ payerKey: funder.publicKey, recentBlockhash: blockhash, instructions: [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: to, lamports })] }).compileToV0Message();
      const tx = new VersionedTransaction(message);
      tx.sign([funder]);
      const signature = bs58.encode(tx.signatures[0]!);
      return { signature, lastValidBlockHeight, send: () => connection.sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 5 }) };
    },
    save,
    log: (l: string) => console.log(`   ${w}: ${l}`),
  };
};
// A buy proposed again costs its proposer one more proposal; the funder sends exactly that first,
// so the wallet's planned budget for the rest stays whole. The target is kept, so a rerun never sends twice.
const topUp = async (w: WalletName, lamports: bigint, key: string): Promise<void> => {
  const id = `${w}:topup:${key}`;
  const rec = (state.funded[id] ??= emptyFunding());
  const target = (state.notes[`topup:${id}`] ??= {});
  if (target.need === undefined) {
    target.need = (BigInt(await connection.getBalance(wallets[w].keypair.publicKey, "confirmed")) + lamports).toString();
    save();
  }
  await fundWallet(rec, BigInt(target.need), fundingDeps(w));
  const sent = rec.transfers.map((t) => `${sol(BigInt(t.lamports))} ${solscan(t.signature)}`);
  console.log(`   topped up ${w}${sent.length === 0 ? ": already held enough" : `: ${sent.join(", ")}`}`);
};

for (const w of WALLETS) {
  const rec = (state.funded[w] ??= emptyFunding());
  await fundWallet(rec, estimate.perWallet[w], fundingDeps(w));
  const sent = rec.transfers.map((t) => `${sol(BigInt(t.lamports))} ${solscan(t.signature)}`);
  console.log(`funded ${w}${sent.length === 0 ? ": already held enough" : `: ${sent.join(", ")}`}`);
}
evidence();

const { runStep, NeedsHuman, Redo } = await import("./lib/seedDemo/run");
const byId = new Map(DEMO_CLUBS.map((c) => [c.id, c]));
for (;;) {
  const today = seedDay(state.startedAtSec, Math.floor(Date.now() / 1000));
  const next = nextStep(steps, new Set(Object.keys(state.done)), today);
  if (next === "finished") {
    console.log("All steps done. Evidence: evidence/seed-demo.json");
    break;
  }
  if (next === "wait") {
    console.log(`Today's steps are done (day ${today + 1} of ${state.days}). Rerun tomorrow (UTC) to continue.`);
    break;
  }
  const plan = byId.get(next.club)!;
  console.log(`\n[${new Date().toISOString()}] ${next.id} (${next.actor}, ${plan.name})`);
  try {
    const signatures = await runStep({ origin, state, save, wallets, topUp, log: (l) => console.log(`   ${l}`) }, plan, next);
    state.done[next.id] = { at: Math.floor(Date.now() / 1000), signatures };
    save();
    evidence();
    for (const s of signatures) console.log(`   ${solscan(s)}`);
  } catch (e) {
    save();
    evidence();
    if (e instanceof Redo) {
      console.log(`   ${e.message}`);
      continue;
    }
    console.error(`   stopped: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(e instanceof NeedsHuman ? 3 : 1);
  }
  if (!QUIET_AFTER.has(next.kind) && gapMin > 0) await new Promise((r) => setTimeout(r, gapMin * 60_000));
}
process.exit(0);
