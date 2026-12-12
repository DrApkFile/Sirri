// One private buy of a test mirror, end to end on devnet, through the app's own code (the demo
// seed's steps, run.ts): a 2-member club is created and set up, both members add money privately
// and record their shares, one proposes a $1 buy of the mirror, the other approves and completes
// it (the dealer settles). The club is not listed and nothing is said in its chat.
//   npm run mirror:buy -- --funder <keypair.json> [--asset tNVDAx] [--origin http://localhost:3000] [--run]
//   npm run mirror:buy -- --funder <keypair.json> --paste <mainnet mint> --wallets <dir> [--run]
// --paste buys a pasted token (task 22 step 3): the dry run asks the server for Sirri's bar; --run
// asks the server's dealer for the token's test mirror (made on this first buy, D13) and buys it.
// Without --run: checks and cost, sends nothing. Resumable like seed:demo (its own state file in
// --wallets, default ~/.sirri-mirror-buy, outside the repo; never the seed's). Afterwards record
// the run with find:run and record:run --out (the command is printed).
// Writes evidence/mirror-buy-<asset>.json with every signature. Devnet only.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { Keypair } from "@solana/web3.js";
import { installBrowserShim, keyWallet, type KeyWallet } from "./lib/seedDemo/browserShim";
import { checkClubFunds, estimateCost, nextStep, planSteps, WALLETS, type ClubPlan, type WalletName } from "./lib/seedDemo/plan";
import { emptyFunding, fundWallet } from "./lib/seedDemo/funding";
import { insideRepo, loadState, REPO, saveState, solscan, solscanAccount, type SeedState } from "./lib/seedDemo/state";

const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};
const fail: (why: string) => never = (why) => {
  console.error(`Refused: ${why}`);
  process.exit(2);
};
const sol = (l: bigint) => `${(Number(l) / 1e9).toFixed(4)} SOL`;

if (existsSync(join(REPO, ".env.local"))) process.loadEnvFile(join(REPO, ".env.local"));
if (process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK !== "devnet") fail("devnet only");
const run = args.includes("--run");
const origin = opt("origin") ?? "http://localhost:3000";
const symbol = opt("asset") ?? "tNVDAx";
const walletDir = resolve(opt("wallets") ?? join(homedir(), ".sirri-mirror-buy"));
const funderPath = opt("funder") ?? fail("--funder <keypair.json> is required");
if (insideRepo(walletDir) || insideRepo(funderPath)) fail("keys must be kept outside the repo");
if (walletDir === resolve(join(homedir(), ".sirri-demo-wallets"))) fail("that is the demo seed's folder; use another");

const { TEST_MIRRORS, registerOnDemand } = await import("../src/lib/dealer/inventory");
const paste = opt("paste");
type Asset = (typeof TEST_MIRRORS)[number];
async function pastedAsset(mainnetMint: string): Promise<Asset> {
  const bar = (await (await fetch(`${origin}/api/dealer/bar?mint=${mainnetMint}`)).json()) as { bar?: { pass: boolean; checks: { result: string; text: string }[] }; symbol?: string | null; stocked?: string | null; detail?: string };
  if (bar.bar === undefined) fail(`the server couldn't check the bar: ${String(bar.detail)}`);
  console.log(`Sirri's bar for ${String(bar.symbol)} (${mainnetMint}): ${bar.bar.pass ? "passes" : "FAILS"}`);
  for (const c of bar.bar.checks) console.log(`   ${c.result.padEnd(4)} ${c.text}`);
  if (!bar.bar.pass) fail("the token doesn't pass the bar");
  if (!run && bar.stocked === null) {
    console.log("Dry run: the test mirror isn't made yet; --run asks the dealer to make it (on the server, rate-limited). Nothing sent.");
    process.exit(0);
  }
  console.log(bar.stocked === null ? "Asking the dealer for its test mirror (made now: about a minute)…" : `The dealer already stocks its test mirror ${bar.stocked}`);
  const res = await fetch(`${origin}/api/dealer/mirrors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mainnetMint }) });
  const made = (await res.json()) as { mirror?: Asset; made?: boolean; error?: string; detail?: string };
  if (made.mirror === undefined) fail(`no test mirror: ${String(made.error)}: ${String(made.detail)}`);
  console.log(`${made.made === true ? "Made" : "Found"} ${made.mirror.symbol} at ${made.mirror.devnetMint}`);
  registerOnDemand([made.mirror]);
  return made.mirror;
}
const asset = paste !== undefined ? await pastedAsset(paste) : (TEST_MIRRORS.find((m) => m.symbol === symbol) ?? fail(`no mirror ${symbol} in inventory.ts`));

const PLAN: ClubPlan = {
  id: "m1",
  name: `Mirror check ${asset.symbol}`,
  theme: paste === undefined ? "xstocks-ecosystem" : "solana-ecosystem",
  members: ["operator", "ana"],
  contributions: { operator: 15_000_000n, ana: 15_000_000n },
  buys: [{ by: "ana", completeBy: "operator" }],
  chat: [],
};
const NAMES: readonly WalletName[] = ["operator", "ana"];
const steps = planSteps([PLAN], 1).filter((s) => s.kind !== "list" && s.kind !== "chat");

mkdirSync(walletDir, { recursive: true, mode: 0o700 });
const readKey = (path: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path, "utf8")) as number[]));
const wallets = Object.fromEntries(
  WALLETS.map((name) => {
    const path = join(walletDir, `${name}.json`);
    if (NAMES.includes(name) && !existsSync(path)) writeFileSync(path, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600, flag: "wx" });
    return [name, existsSync(path) ? keyWallet(readKey(path)) : keyWallet(Keypair.generate())];
  }),
) as Record<WalletName, KeyWallet>;

installBrowserShim(origin);
const { browserConnection } = await import("../src/lib/solana/browser");
const { fetchPrices, SOL_KEY } = await import("../src/lib/club/snapshot");
const { valueMicroUsd, baseForMicroUsd } = await import("../src/core/money");
const { SystemProgram, TransactionMessage, VersionedTransaction } = await import("@solana/web3.js");
const bs58 = (await import("bs58")).default;
const connection = browserConnection(origin);

const status = (await (await fetch(`${origin}/api/status`)).json()) as { network?: unknown };
if (status.network !== "devnet") fail(`${origin} says its network is ${String(status.network)}`);
if ((await connection.getGenesisHash()) !== DEVNET_GENESIS) fail("not devnet");

const prices = await fetchPrices([]);
const solPrice = prices.get(SOL_KEY);
const assetPrice = prices.get(asset.devnetMint);
if (solPrice?.kind !== "priced" || assetPrice?.kind !== "priced") fail(`no CoinGecko price for SOL or ${asset.symbol} right now (is the server running the new inventory?)`);
const solMicroUsd = valueMicroUsd(1_000_000_000n, 9, solPrice.usd);
const funds = checkClubFunds(PLAN, solMicroUsd, BigInt(process.env.DEALER_SPREAD_BPS ?? "50"));
if (!funds.ok) fail(funds.reason);
const multisigRent = BigInt(await connection.getMinimumBalanceForRentExemption(1_000)); // generous: a 2-member multisig is smaller
const estimate = estimateCost([PLAN], () => multisigRent, baseForMicroUsd(1_000_000n, asset.decimals, assetPrice.usd));
const funder = readKey(funderPath);
const statePath = join(walletDir, "state.json");
const saved = loadState(statePath);
console.log(`mirror:buy ${run ? "RUN" : "dry run"} · ${asset.symbol} (${asset.realName}, test mirror) · server ${origin}`);
console.log(`SOL $${(Number(solMicroUsd) / 1e6).toFixed(2)}; $1 ≈ ${estimate.dealerUnits} ${asset.symbol} base units; ${steps.length} steps`);
for (const n of NAMES) console.log(`  ${n.padEnd(9)} ${wallets[n].address} needs ${sol(estimate.perWallet[n])}`);
console.log(`  funder ${funder.publicKey.toBase58()} has ${sol(BigInt(await connection.getBalance(funder.publicKey, "confirmed")))}`);
if (!run) {
  console.log("Dry run: nothing sent. Add --run.");
  process.exit(0);
}

const state: SeedState = saved ?? { version: 1, network: "devnet", origin, startedAtSec: Math.floor(Date.now() / 1000), days: 1, clubs: {}, done: {}, started: {}, notes: {}, funded: {} };
if (state.origin !== origin) fail(`this run started against ${state.origin}`);
const save = () => saveState(statePath, state);
const evidencePath = join(REPO, "evidence", `mirror-buy-${asset.symbol}.json`);
const evidence = () => {
  const club = state.clubs[PLAN.id];
  writeFileSync(
    evidencePath,
    `${JSON.stringify(
      {
        test: "mirror-buy",
        class: "real (devnet)",
        network: "devnet",
        origin,
        asset: { symbol: asset.symbol, devnetMint: asset.devnetMint, mainnetMint: asset.pricedBy.mainnetMint, coingeckoId: asset.coingeckoId },
        club: club === undefined ? null : { multisig: club.multisig, vault: club.vault, solscan: solscanAccount(club.multisig) },
        members: NAMES.map((n) => wallets[n].address),
        funding: Object.values(state.funded).flatMap((f) => f.transfers.map((t) => ({ lamports: t.lamports, signature: t.signature }))),
        steps: steps.filter((s) => state.done[s.id] !== undefined).map((s) => ({ id: s.id, kind: s.kind, actor: wallets[s.actor].address, at: new Date(state.done[s.id]!.at * 1000).toISOString(), signatures: state.done[s.id]!.signatures, solscan: state.done[s.id]!.signatures.map(solscan) })),
        updatedAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
  );
};

for (const n of NAMES) {
  const rec = (state.funded[n] ??= emptyFunding());
  const to = wallets[n].keypair.publicKey;
  await fundWallet(rec, estimate.perWallet[n], {
    rpc: connection,
    balance: async () => BigInt(await connection.getBalance(to, "confirmed")),
    sign: async (lamports) => {
      const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
      const tx = new VersionedTransaction(new TransactionMessage({ payerKey: funder.publicKey, recentBlockhash: blockhash, instructions: [SystemProgram.transfer({ fromPubkey: funder.publicKey, toPubkey: to, lamports })] }).compileToV0Message());
      tx.sign([funder]);
      return { signature: bs58.encode(tx.signatures[0]!), lastValidBlockHeight, send: () => connection.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed", maxRetries: 5 }) };
    },
    save,
    log: (l) => console.log(`   ${n}: ${l}`),
  });
}
evidence();

const { runStep, NeedsHuman, Redo } = await import("./lib/seedDemo/run");
for (;;) {
  const next = nextStep(steps, new Set(Object.keys(state.done)), 0);
  if (next === "finished" || next === "wait") break;
  console.log(`\n[${new Date().toISOString()}] ${next.id} (${next.actor})`);
  try {
    const signatures = await runStep({ origin, state, save, wallets, log: (l) => console.log(`   ${l}`), buyAsset: asset }, PLAN, next);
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
}
console.log(`\nDone. Evidence: evidence/mirror-buy-${asset.symbol}.json`);
console.log(`Record it: npm run find:run -- "$(jq -r .clubs.m1.inviteUrl ${statePath})"   then the printed record:run with --mint ${asset.devnetMint} --out evidence/mirror-buy-${asset.symbol}-record.json`);
process.exit(0);
