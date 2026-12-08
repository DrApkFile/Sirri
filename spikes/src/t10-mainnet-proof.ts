// T10: the smallest real mainnet proof that a member can pay a Sirri club's account privately
// through Gloam on gloam.trade (task 12).
//
//   npm run t10                                   dry run: reads mainnet + CoinGecko, prints the exact cost. Sends nothing.
//   npm run t10 -- --live --spend-real-sol        does it (resumable: rerun continues where it stopped).
//
// Flow, the same as a Sirri club (spikes T1/T4, src/lib/club/setup.ts):
//   1. Squads multisig, 1 member (the fresh wallet), threshold 1; fund the vault for the registry record's rent.
//   2. Vote #1: the vault registers its private address (club key derivation as T1 / src/lib/rings/vault.ts).
//   3. Execute vote #1.
//   4. Gloam on gloam.trade: open the wallet's private account (message signature), register it
//      (Gloam's relay pays), add ~$1 of SOL (the wallet pays the network fee), pay the vault privately
//      (Gloam's relay pays the fee).
//   5. Read the vault's private balance with the club key: the payment must be there.
//
// Keys: a FRESH mainnet wallet the owner makes, in MAINNET_PROOF_DIR (default ~/.sirri-mainnet-proof),
// which must be outside this repo. The club key and the multisig's create key are saved there too, never
// in the repo. The devnet payer and member keys are refused. Only public facts go to evidence/.
import { config as loadEnv } from "dotenv";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import * as multisig from "@sqds/multisig";
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionMessage,
  VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import { address } from "@solana/kit";
import { SOL_MINT, Wallet, syncWallet, initializePoseidon } from "@heliuslabs/spr";
import { LocalKeys } from "@heliuslabs/spr/client";
import { ProgramOwner, ShieldedPda } from "@heliuslabs/spr/program";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { buildRegistrationTransaction, isWalletRegistered } from "@heliuslabs/spr/wallet";
import { openSolanaAccount, solanaKeypairWallet, registerSolanaAccount, addToSolanaPrivate, paySolanaPrivately,
  isSolanaAccountRegistered, solanaBalances, solanaRelayStatus } from "@gloamtrade/sdk/solana";
import { rpcUrl, ringsClient, loadSecret, instructionsOf, explorer, Evidence, errText, PATIENT_POLL } from "./common.js";

// The app keeps HELIUS_API_KEY and the CoinGecko key in the root .env.local; spikes/.env (if any) wins.
loadEnv({ path: resolve(import.meta.dirname, "..", "..", ".env.local"), quiet: true });
const NET = "mainnet" as const;
const LIVE = process.argv.includes("--live");
if (LIVE && !process.argv.includes("--spend-real-sol")) {
  console.error("--live spends real SOL on mainnet. Add --spend-real-sol to confirm.");
  process.exit(2);
}
const usdArg = process.argv.indexOf("--usd");
const PAY_USD = usdArg > 0 ? Number(process.argv[usdArg + 1]) : 1;
if (!Number.isFinite(PAY_USD) || PAY_USD <= 0 || PAY_USD > 5) throw new Error("--usd must be between 0 and 5 (this is a tiny proof)");

// ---- Sizes (bytes), from Squads v4's account layouts, checked against run 3's devnet accounts (8 Dec):
// multisig 198 B with 2 members (132 + 33 per member), proposal 262 B (70 + 96 per member),
// vote #1's vault transaction 309 B (the registration; independent of members), registry record 100 B.
const MEMBERS = 1;
const SIZE = { multisig: 132 + 33 * MEMBERS, proposal: 70 + 96 * MEMBERS, vaultTx: 309, record: 100, empty: 0 } as const;
// Compute limits this spike sets (run 3 used: create 15,838; propose+approve 53,135 + 9,445; execute 29,519).
const CU = { create: 60_000, propose: 150_000, execute: 400_000, add: 200_000 } as const;
const SIG_FEE = 5_000n;
// Gloam's add: Helius's price + 20%, within [20,000, 1,000,000] micro-lamports per CU (sdk solana.js addUnitPrice).
const ADD_PRICE_MIN = 20_000n;
const ADD_PRICE_MAX = 1_000_000n;
const PRICE_FLOOR = 20_000n; // micro-lamports per CU for our own Squads transactions

const REPO = resolve(import.meta.dirname, "..", "..");
const DIR = resolve(process.env.MAINNET_PROOF_DIR || join(homedir(), ".sirri-mainnet-proof"));
const WALLET_FILE = join(DIR, "wallet.json");
const STATE_FILE = join(DIR, "club.json");
if (DIR === REPO || DIR.startsWith(REPO + sep)) {
  console.error(`MAINNET_PROOF_DIR (${DIR}) is inside the repo. Keys must live outside it.`);
  process.exit(2);
}

const sol = (l: bigint) => `${(Number(l) / 1e9).toFixed(6)} SOL`;
const usdOf = (l: bigint, price: number | null) => (price === null ? "—" : `$${((Number(l) / 1e9) * price).toFixed(4)}`);
const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
const priorityFee = (microPerCu: bigint, units: number) => ceilDiv(microPerCu * BigInt(units), 1_000_000n);

async function solUsd(): Promise<number | null> {
  const key = process.env.COINGECKO_API_KEY;
  const pro = (process.env.COINGECKO_PLAN ?? "pro") === "pro";
  const url = `${pro && key ? "https://pro-api.coingecko.com" : "https://api.coingecko.com"}/api/v3/simple/price?ids=solana&vs_currencies=usd`;
  try {
    const res = await fetch(url, { headers: key ? { [pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"]: key } : {} });
    const body = (await res.json()) as { solana?: { usd?: unknown } };
    const p = body.solana?.usd;
    return typeof p === "number" && p > 0 ? p : null;
  } catch (e) {
    console.error(`CoinGecko price unavailable (${errText(e)}): USD shown as —`);
    return null;
  }
}

function devnetPubkeys(): string[] {
  const out: string[] = [];
  for (const p of [process.env.PAYER_KEYPAIR, process.env.MEMBER_KEYPAIR || "evidence/member-keypair.json"]) {
    if (p && existsSync(p)) out.push(Keypair.fromSecretKey(loadSecret(p)).publicKey.toBase58());
  }
  return out;
}

interface Line { step: string; what: string; lamports: bigint; kind: "fee" | "rent" | "moved" | "relay" }

// ------------------------------------------------------------------ cost (dry run and live check)
const connection = new Connection(rpcUrl(NET), "confirmed");
const [programConfigPda] = multisig.getProgramConfigPda({});
const programConfig = await multisig.accounts.ProgramConfig.fromAccountAddress(connection, programConfigPda);
const creationFee = BigInt(programConfig.multisigCreationFee.toString());
const rent = async (bytes: number) => BigInt(await connection.getMinimumBalanceForRentExemption(bytes));
const [rMultisig, rProposal, rVaultTx, rRecord, rEmpty] = await Promise.all([rent(SIZE.multisig), rent(SIZE.proposal), rent(SIZE.vaultTx), rent(SIZE.record), rent(SIZE.empty)]);
const relay = await solanaRelayStatus({ network: NET }); // gloam.trade (no baseUrl: never the local devnet relay)
const helius = relay.priorityMicroLamports;
const ourPrice = (() => {
  const p = helius === null ? 0n : BigInt(Math.ceil(helius * 1.2));
  return p < PRICE_FLOOR ? PRICE_FLOOR : p;
})();
const addPrice = (() => {
  const p = helius === null ? 0n : BigInt(Math.ceil(helius * 1.2));
  return p < ADD_PRICE_MIN ? ADD_PRICE_MIN : p > ADD_PRICE_MAX ? ADD_PRICE_MAX : p;
})();
const price = await solUsd();
if (LIVE && price === null) throw new Error("No CoinGecko SOL price, so the ~$1 amount can't be sized. Nothing was sent.");
const PAY_LAMPORTS = price === null ? 0n : ceilDiv(BigInt(Math.round((PAY_USD / price) * 1e9)), 100_000n) * 100_000n; // up to 0.0001 SOL
const VAULT_FUND = rRecord + rEmpty; // the record's rent; what's left keeps the vault rent-exempt (stays in the club)

const lines: Line[] = [
  { step: "1 create club", what: "network fee (2 signatures)", lamports: 2n * SIG_FEE, kind: "fee" },
  { step: "1 create club", what: `priority fee (${CU.create.toLocaleString()} CU at ${ourPrice} µL/CU)`, lamports: priorityFee(ourPrice, CU.create), kind: "fee" },
  { step: "1 create club", what: `Squads multisig rent (${SIZE.multisig} B, ${MEMBERS} member)`, lamports: rMultisig, kind: "rent" },
  { step: "1 create club", what: "Squads creation fee (program config, mainnet)", lamports: creationFee, kind: "fee" },
  { step: "1 create club", what: `fund the club's vault: registry record rent (${SIZE.record} B)`, lamports: rRecord, kind: "rent" },
  { step: "1 create club", what: "fund the club's vault: left in the vault (rent-exempt minimum, stays in the club)", lamports: rEmpty, kind: "moved" },
  { step: "2 vote #1", what: "network fee (1 signature)", lamports: SIG_FEE, kind: "fee" },
  { step: "2 vote #1", what: `priority fee (${CU.propose.toLocaleString()} CU)`, lamports: priorityFee(ourPrice, CU.propose), kind: "fee" },
  { step: "2 vote #1", what: `Squads vault transaction rent (${SIZE.vaultTx} B)`, lamports: rVaultTx, kind: "rent" },
  { step: "2 vote #1", what: `Squads proposal rent (${SIZE.proposal} B)`, lamports: rProposal, kind: "rent" },
  { step: "3 register vault", what: "network fee (1 signature)", lamports: SIG_FEE, kind: "fee" },
  { step: "3 register vault", what: `priority fee (${CU.execute.toLocaleString()} CU)`, lamports: priorityFee(ourPrice, CU.execute), kind: "fee" },
  { step: "4 Gloam account", what: "open (a message signature) and register: Gloam's relay pays fee and record rent", lamports: 0n, kind: "relay" },
  { step: "4 Gloam add", what: "network fee (1 signature)", lamports: SIG_FEE, kind: "fee" },
  { step: "4 Gloam add", what: `priority fee (${CU.add.toLocaleString()} CU at ${addPrice} µL/CU, Gloam's add price)`, lamports: priorityFee(addPrice, CU.add), kind: "fee" },
  { step: "4 Gloam add", what: `the payment itself (~$${PAY_USD}), into the wallet's Gloam private account`, lamports: PAY_LAMPORTS, kind: "moved" },
  { step: "5 pay privately", what: "Gloam's relay pays the fee; the amount moves from Gloam to the club's vault", lamports: 0n, kind: "relay" },
];
const spent = lines.filter((l) => l.kind === "fee" || l.kind === "rent").reduce((a, l) => a + l.lamports, 0n);
const moved = lines.filter((l) => l.kind === "moved").reduce((a, l) => a + l.lamports, 0n);
const total = spent + moved;
const margin = ceilDiv(total, 10n); // fee prices move between now and the run
const toFund = ceilDiv(total + margin, 100_000n) * 100_000n;

console.log(`\nT10 mainnet proof: cost ${LIVE ? "(live check)" : "(dry run: nothing is sent)"}`);
console.log(`SOL price: ${price === null ? "— (CoinGecko unavailable)" : `$${price} (CoinGecko)`} · Helius priority price via gloam.trade: ${helius ?? "—"} µL/CU`);
console.log(`Gloam relay on mainnet (gloam.trade): on=${relay.on} funded=${relay.funded} relayer=${relay.relayer ?? "—"}`);
console.log(`Squads program config: creation fee ${creationFee} lamports, treasury ${programConfig.treasury.toBase58()}\n`);
const w = Math.max(...lines.map((l) => l.what.length));
for (const l of lines) console.log(`  ${l.step.padEnd(17)} ${l.what.padEnd(w)}  ${sol(l.lamports).padStart(15)}  ${usdOf(l.lamports, price).padStart(9)}`);
console.log(`\n  Spent for good (fees + rent):              ${sol(spent).padStart(15)}  ${usdOf(spent, price).padStart(9)}`);
console.log(`  Moved, still the club's/yours (vault):    ${sol(moved).padStart(15)}  ${usdOf(moved, price).padStart(9)}`);
console.log(`  Total needed:                              ${sol(total).padStart(15)}  ${usdOf(total, price).padStart(9)}`);
console.log(`  Fund the wallet with (total + 10%, rounded): ${sol(toFund)}  ${usdOf(toFund, price)}`);
console.log(`\n  Rent is not refundable here: Squads accounts have no rent collector (as in the app), the records stay.`);
console.log(`  Not included: getting the ~$${PAY_USD} back out of the club (another vote and a private transfer).`);

const costRecord = {
  network: NET, at: new Date().toISOString(), solUsd: price, payUsd: PAY_USD, payLamports: PAY_LAMPORTS.toString(),
  heliusPriorityMicroLamports: helius, ourPriceMicroLamports: ourPrice.toString(), addPriceMicroLamports: addPrice.toString(),
  relay, squadsCreationFee: creationFee.toString(), sizes: SIZE, computeLimits: CU,
  lines: lines.map((l) => ({ ...l, lamports: l.lamports.toString() })),
  spent: spent.toString(), moved: moved.toString(), total: total.toString(), toFund: toFund.toString(),
};
mkdirSync("evidence", { recursive: true });
writeFileSync("evidence/t10-mainnet-cost.json", JSON.stringify(costRecord, null, 2));
console.log(`\n  evidence/t10-mainnet-cost.json (public facts only)`);

// ------------------------------------------------------------------ wallet check
const devnetKeys = devnetPubkeys();
let wallet: Keypair | undefined;
if (existsSync(WALLET_FILE)) {
  wallet = Keypair.fromSecretKey(loadSecret(WALLET_FILE));
  if (devnetKeys.includes(wallet.publicKey.toBase58())) {
    console.error(`\n${WALLET_FILE} is a devnet test key (PAYER_KEYPAIR or the spike member). Make a fresh one.`);
    process.exit(2);
  }
  const bal = BigInt(await connection.getBalance(wallet.publicKey));
  console.log(`\nWallet ${wallet.publicKey.toBase58()} holds ${sol(bal)} on mainnet (needs ${sol(toFund)}).`);
} else {
  console.log(`\nNo wallet yet. Make a fresh one (outside the repo), then fund it with ${sol(toFund)}:`);
  console.log(`  mkdir -p ${DIR} && chmod 700 ${DIR}`);
  console.log(`  solana-keygen new --no-bip39-passphrase -o ${WALLET_FILE}`);
  console.log(`  solana-keygen pubkey ${WALLET_FILE}`);
}
console.log(`\nThen, from spikes/:  npm run t10 -- --live --spend-real-sol${PAY_USD === 1 ? "" : ` --usd ${PAY_USD}`}`);
if (!LIVE) process.exit(0);

// ------------------------------------------------------------------ live
if (wallet === undefined) throw new Error(`No wallet at ${WALLET_FILE}. Nothing was sent.`);
if (!relay.on || !relay.funded || relay.network !== NET) throw new Error("Gloam's mainnet relay is off or unfunded right now. Nothing was sent.");
const me = wallet;
const ev = new Evidence("t10-mainnet-proof", "Can a member pay a Sirri club's account privately through Gloam on gloam.trade (mainnet)?");

interface State { createKeySecret?: number[]; clubSeedHex?: string; multisig?: string; vault?: string; sigs: Record<string, string> }
const state: State = existsSync(STATE_FILE) ? (JSON.parse(readFileSync(STATE_FILE, "utf8")) as State) : { sigs: {} };
const save = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), { mode: 0o600 });
if (state.createKeySecret === undefined) {
  // Saved before anything is sent, so a rerun after a lost answer finds the same club.
  state.createKeySecret = Array.from(Keypair.generate().secretKey);
  state.clubSeedHex = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex");
  save();
}
const createKey = Keypair.fromSecretKey(Uint8Array.from(state.createKeySecret));
const [multisigPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
const [vaultPda] = multisig.getVaultPda({ multisigPda, index: 0 });
state.multisig = multisigPda.toBase58();
state.vault = vaultPda.toBase58();
save();
ev.step("club addresses", { multisig: state.multisig, vault: state.vault, member: me.publicKey.toBase58() });

async function send(name: string, ixs: TransactionInstruction[], units: number, signers: Keypair[]): Promise<string> {
  const done = state.sigs[name];
  if (done !== undefined) return done;
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({ payerKey: me.publicKey, recentBlockhash: blockhash, instructions: [
    ComputeBudgetProgram.setComputeUnitLimit({ units }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: ourPrice }),
    ...ixs,
  ] }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  tx.sign(signers);
  const sim = await connection.simulateTransaction(tx, { sigVerify: false });
  if (sim.value.err) throw new Error(`${name}: simulation failed, nothing sent: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-5).join(" | ")}`);
  const signature = await connection.sendTransaction(tx, { skipPreflight: true, maxRetries: 5 });
  state.sigs[name] = signature; // recorded before confirming: a rerun checks it instead of sending again
  save();
  const res = await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`${name}: ${signature} failed on chain: ${JSON.stringify(res.value.err)}`);
  ev.step(name, { tx: explorer(signature, NET) });
  return signature;
}

try {
  await initializePoseidon();
  const bal = BigInt(await connection.getBalance(me.publicKey));
  if (Object.keys(state.sigs).length === 0 && bal < total) ev.finish("BLOCKED", `Wallet holds ${sol(bal)}, needs ${sol(total)}. Nothing was sent.`);

  // 1. Club: 1-of-1 Squads multisig + vault funded for the record's rent.
  // Resume by what exists on chain: a recorded signature whose account never appeared was dropped.
  if ((await connection.getAccountInfo(multisigPda)) === null) {
    delete state.sigs.create;
    await send("create", [
      multisig.instructions.multisigCreateV2({ treasury: programConfig.treasury, creator: me.publicKey, multisigPda, configAuthority: null, threshold: 1,
        members: [{ key: me.publicKey, permissions: multisig.types.Permissions.all() }], timeLock: 0, createKey: createKey.publicKey, rentCollector: null }),
      SystemProgram.transfer({ fromPubkey: me.publicKey, toPubkey: vaultPda, lamports: VAULT_FUND }),
    ], CU.create, [me, createKey]);
  }

  // 2–3. Vote #1 registers the vault's private address (same derivation as T1 and src/lib/rings/vault.ts).
  const client = ringsClient(NET);
  const seed = Uint8Array.from(Buffer.from(state.clubSeedHex!, "hex"));
  const clubViewing = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(seed)));
  const vaultAddr = address(vaultPda.toBase58());
  const shielded = ShieldedPda.withViewingKey(vaultAddr, ProgramOwner.nullifierKey(), clubViewing.viewingKey().clone()).shieldedAddress();
  if (!(await isWalletRegistered({ rpc: client as never, owner: vaultAddr }))) {
    const reg = await buildRegistrationTransaction({ client, owner: vaultAddr, address: shielded, payer: vaultAddr });
    const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex: 1n });
    if (reg !== undefined && (await connection.getAccountInfo(proposalPda)) === null) {
      delete state.sigs.propose;
      const { blockhash } = await connection.getLatestBlockhash();
      const inner = new TransactionMessage({ payerKey: vaultPda, recentBlockhash: blockhash, instructions: instructionsOf(reg) });
      await send("propose", [
        multisig.instructions.vaultTransactionCreate({ multisigPda, transactionIndex: 1n, creator: me.publicKey, vaultIndex: 0, ephemeralSigners: 0, transactionMessage: inner }),
        multisig.instructions.proposalCreate({ multisigPda, transactionIndex: 1n, creator: me.publicKey }),
        multisig.instructions.proposalApprove({ multisigPda, transactionIndex: 1n, member: me.publicKey }),
      ], CU.propose, [me]);
    }
    const { instruction, lookupTableAccounts } = await multisig.instructions.vaultTransactionExecute({ connection, multisigPda, transactionIndex: 1n, member: me.publicKey });
    if (lookupTableAccounts.length > 0) throw new Error("vote #1 unexpectedly uses lookup tables");
    delete state.sigs.execute; // not registered yet, so any earlier execute didn't land
    await send("execute", [instruction], CU.execute, [me]);
  }
  if (!(await isWalletRegistered({ rpc: client as never, owner: vaultAddr }))) ev.finish("FAIL", "Vote #1 executed but the vault has no Rings registry record.");
  ev.step("vault registered with Rings", { vault: vaultPda.toBase58() });

  // 4. Gloam on gloam.trade (the SDK's default base URL; GLOAM_BASE_URL is deliberately not read here).
  const account = await openSolanaAccount({ wallet: await solanaKeypairWallet(loadSecret(WALLET_FILE)), network: NET });
  ev.step("opened the member's Gloam private account", { address: account.address });
  if (!(await isSolanaAccountRegistered(account))) {
    const r = await registerSolanaAccount(account);
    ev.step("registered the Gloam account (Gloam's relay pays)", { tx: r.signature === null ? null : explorer(r.signature, NET) });
  }
  if (!(await isSolanaAccountRegistered(account, vaultPda.toBase58()))) ev.step("Gloam's connection doesn't see the vault's record yet; paying anyway");
  if (state.sigs.pay === undefined) {
    const have = (await solanaBalances(account)).sol ?? 0n;
    if (have < PAY_LAMPORTS && state.sigs.add === undefined) {
      const add = await addToSolanaPrivate(account, { asset: "SOL", amount: PAY_LAMPORTS - have });
      state.sigs.add = add.signature; save();
      ev.step("added SOL to the Gloam private account (public: wallet, SOL, amount)", { tx: explorer(add.signature, NET), state: add.state });
    }
    const pay = await paySolanaPrivately(account, { to: vaultPda.toBase58(), asset: "SOL", amount: PAY_LAMPORTS });
    state.sigs.pay = pay.signature; save();
    ev.step("paid the club's vault privately through Gloam", { tx: explorer(pay.signature, NET), state: pay.state });
    if (pay.state !== "landed") ev.finish("FAIL", `The Gloam payment did not land (${pay.state}).`, { sigs: state.sigs });
  }

  // 5. The club reads its own account with the club key.
  const slot = await client.confirmTransaction(state.sigs.pay as never);
  const vaultWallet = new Wallet({ identity: shielded });
  await syncWallet({ client, wallet: vaultWallet, keys: LocalKeys.fromKeys({ address: shielded, viewingKeys: [clubViewing.viewingKey().clone()], nullifierKey: ProgramOwner.nullifierKey() }, client.proofService), config: { requireSlot: slot, retry: PATIENT_POLL } });
  const got = vaultWallet.balance(SOL_MINT).amount;
  ev.step("club's private balance, read with the club key", { lamports: got });
  const pub = { multisig: state.multisig, vault: state.vault, sigs: state.sigs, payLamports: PAY_LAMPORTS.toString(), cost: costRecord };
  if (got >= PAY_LAMPORTS) ev.finish("PASS", `On mainnet, a member paid a Sirri club's account (Squads vault, registered with Rings) privately through Gloam on gloam.trade; the club read ${got} lamports with its key.`, pub);
  ev.finish("FAIL", `The payment landed but the club's private balance reads ${got} lamports.`, pub);
} catch (e) {
  ev.finish("BLOCKED", `Stopped: ${errText(e)}`, { sigs: state.sigs, multisig: state.multisig, vault: state.vault });
}
