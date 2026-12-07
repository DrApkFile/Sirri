// T9: Can the club's payment and the dealer's delivery settle in ONE transaction, so that
// neither side can end up paid-but-undelivered or delivered-but-unpaid?
//
//  1. Club (T1's vault) proposes a private SOL payment to the dealer (T6/T7's dealer).
//     Both members approve. Execution is HELD.
//  2. Dealer reads the approved, unexecuted payment (T7's read, `dealer-read.ts`).
//  3. Dealer builds ONE transaction: compute limit + Squads `vaultTransactionExecute`
//     (a member executes) + the dealer's own Rings delivery of tSPYx to the vault.
//     Sizes are measured for v1 (the SDK's format), v0, and v0 with lookup tables.
//  4. Dealer partially signs (it is the fee payer); the member co-signs; send.
//     PASS 1: it lands, and private syncs show both legs moved (vault +tSPYx, dealer +SOL).
//  Attacks (each must fail):
//   A1. Remove the delivery, reuse the dealer's signature: the signature no longer verifies.
//   A2. Remove the execute (a club taking delivery without paying): same.
//   B.  The club spends the notes behind its payment before the combined transaction is sent:
//       the whole transaction fails and the dealer keeps its tSPYx.
//   C.  A member lifts the dealer's Rings delivery out of the already-built combined message and
//       sends it alone: a member as fee payer, no dealer signature. Two forms: the dealer left in
//       the accounts as a non-signer, and the dealer replaced by the member. A control (same
//       instructions, dealer-signed, simulated only, never sent) shows the proof and notes were
//       still good, so a refusal is down to the missing dealer signature. Runs before the honest
//       send, while the dealer's notes are live; it builds nothing new.
//
// T9_ONLY=C reruns only check C: no proposals, no spending. It takes the delivery out of a combined
// transaction already on chain (T9_C_SOURCE_SIG, default: attack B's failed transaction from
// evidence/t9-atomic-settlement.json, whose delivery notes were never spent). If the control shows
// those notes are no longer good, it syncs a fresh dealer wallet and builds one delivery (not sent).
// It writes evidence/t9c-delivery-without-dealer.json.
//
// Spends 2 × T9_PAY_LAMPORTS (default 500,000) of the vault's private SOL (one is paid to
// the dealer, one is moved vault → vault by attack B) and T9_DELIVER_UNITS (default 1,000)
// of the dealer's private tSPYx. Run T1, T6 (and T4 to top up the vault) first.
import { Connection, PublicKey, Keypair, type TransactionInstruction } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { address, pipe, createTransactionMessage, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageConfig, setTransactionMessageComputeUnitLimit, appendTransactionMessageInstructions,
  compressTransactionMessageUsingAddressLookupTables, compileTransaction, getCompiledTransactionMessageDecoder,
  getInstructionsFromCompiledTransactionMessage, getTransactionSize, getTransactionSizeLimit, partiallySignTransaction,
  signTransaction, verifySignature, getBase64EncodedWireTransaction, AccountRole, isSignerRole, downgradeRoleToNonSigner,
  getTransactionDecoder,
  type Address, type Blockhash, type Instruction, type Transaction, type KeyPairSigner } from "@solana/kit";
import { SOL_MINT, Wallet, syncWallet, initializePoseidon } from "@heliuslabs/spr";
import { LocalKeys } from "@heliuslabs/spr/client";
import { ProgramOwner, ShieldedPda } from "@heliuslabs/spr/program";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { buildTransferTransaction } from "@heliuslabs/spr/wallet";
import { deserializeWallet, serializeWallet } from "@heliuslabs/spr/transaction";
import { existsSync, readFileSync } from "node:fs";
import { env, rpcUrl, ringsClient, loadSecret, actor, memberActor, instructionsOf, explorer,
  Evidence, loadState, errText, PATIENT_POLL } from "./common.js";
import { proposeAndApprove, runAsVault } from "./squads.js";
import { balanceOf, readApprovedPayment, ringsNullifiers } from "./dealer-read.js";

const NET = "devnet" as const;
const PAY = BigInt(process.env.T9_PAY_LAMPORTS || "500000");
const DELIVER = BigInt(process.env.T9_DELIVER_UNITS || "1000");
const CU_LIMIT = 1_400_000; // the most a transaction may ask for; Squads execute alone already needs it (CLAUDE.md)
const LOADED_DATA_LIMIT = 64 * 1024 * 1024; // what the SDK sets on its own v1 transactions

const ONLY = process.env.T9_ONLY ?? "";
const ev: Evidence = ONLY === "C"
  ? new Evidence("t9c-delivery-without-dealer", "Can a member send the dealer's delivery, lifted out of the combined transaction, without the dealer's signature?")
  : new Evidence("t9-atomic-settlement", "Can the club's Squads-approved payment and the dealer's private delivery settle atomically in one transaction?");
if (ONLY !== "" && ONLY !== "C") ev.finish("BLOCKED", `T9_ONLY=${ONLY}: only C can be run on its own.`);
const state = loadState();
if (!state.multisig || !state.vault || !state.clubViewingSeedHex) ev.finish("BLOCKED", "Run T1 first (needs its club, vault and viewing key).");
if (!state.testStockMint || !existsSync("evidence/dealer-keypair.json")) ev.finish("BLOCKED", "Run T6 first (needs the registered dealer and tSPYx).");

// ---------- raw JSON-RPC (version-agnostic; web3.js v1 can't parse version 1 transactions) ----------
class RpcError extends Error {
  constructor(readonly method: string, readonly detail: unknown) { super(`${method}: ${JSON.stringify(detail).slice(0, 1500)}`); }
}
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await (await fetch(rpcUrl(NET), { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json() as { result?: T; error?: unknown };
  if (res.error !== undefined) throw new RpcError(method, res.error);
  return res.result as T;
}
type Lifetime = { blockhash: Blockhash; lastValidBlockHeight: bigint };
async function latestBlockhash(): Promise<Lifetime> {
  const r = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  return { blockhash: r.value.blockhash as Blockhash, lastValidBlockHeight: BigInt(r.value.lastValidBlockHeight) };
}
const wire = (tx: Transaction) => getBase64EncodedWireTransaction(tx);
async function send(tx: Transaction, skipPreflight: boolean): Promise<string> {
  return rpc<string>("sendTransaction", [wire(tx), { encoding: "base64", skipPreflight, preflightCommitment: "confirmed", maxRetries: 5 }]);
}
type Status = { slot: number; err: unknown; confirmationStatus: string | null };
/** Polls the signature (no websockets). null = not seen within the timeout (dropped or never sent). */
async function waitFor(sig: string, timeoutMs = 60_000): Promise<Status | null> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const r = await rpc<{ value: (Status | null)[] }>("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]);
    const s = r.value[0];
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return s;
    await new Promise((res) => setTimeout(res, 2000));
  }
  return null;
}
/** sigVerify on needs a real, fresh blockhash and every signature; off replaces the blockhash. */
async function simulate(tx: Transaction, sigVerify = false) {
  try {
    const r = await rpc<{ value: { err: unknown; unitsConsumed?: number; logs?: string[] } }>("simulateTransaction",
      [wire(tx), { encoding: "base64", sigVerify, replaceRecentBlockhash: !sigVerify, commitment: "confirmed" }]);
    return { err: r.value.err, unitsConsumed: r.value.unitsConsumed ?? null, logTail: r.value.err === null ? [] : (r.value.logs ?? []).slice(-12) };
  } catch (e) { return { err: errText(e), unitsConsumed: null, logTail: [] }; }
}
type TxRecord = { meta: { err: unknown; fee: number; computeUnitsConsumed?: number; loadedAddresses?: { writable: string[]; readonly: string[] };
  preTokenBalances?: unknown[]; postTokenBalances?: unknown[] }; transaction: { message: { accountKeys: string[] } } };
/** A landed (or failed-on-chain) transaction, as kit wire bytes. */
async function getWireTx(sig: string): Promise<Transaction> {
  const r = await rpc<{ transaction: [string, string] } | null>("getTransaction", [sig, { encoding: "base64", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]);
  if (r === null) throw new Error(`transaction ${sig} not found`);
  return getTransactionDecoder().decode(Buffer.from(r.transaction[0], "base64")) as Transaction;
}
async function getTx(sig: string): Promise<TxRecord | null> {
  for (let i = 0; i < 10; i++) {
    const r = await rpc<TxRecord | null>("getTransaction", [sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]);
    if (r) return r;
    await new Promise((res) => setTimeout(res, 2000));
  }
  return null;
}

// ---------- building the combined transaction ----------
/** web3.js instruction (Squads SDK) → kit instruction. */
function kitIx(ix: TransactionInstruction): Instruction {
  return {
    programAddress: address(ix.programId.toBase58()),
    accounts: ix.keys.map((k) => ({ address: address(k.pubkey.toBase58()),
      role: k.isSigner ? (k.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER) : (k.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY) })),
    data: Uint8Array.from(ix.data),
  };
}
/** The instructions of an SDK-built (version 1) transaction, as kit instructions. */
function kitInstructionsOf(tx: Transaction): Instruction[] {
  return [...getInstructionsFromCompiledTransactionMessage(getCompiledTransactionMessageDecoder().decode(tx.messageBytes))] as Instruction[];
}
const SQUADS_PROGRAM = address(multisig.PROGRAM_ID.toBase58());
const COMPUTE_BUDGET_PROGRAM = address("ComputeBudget111111111111111111111111111111");
/** The dealer's half of a combined (or delivery-only) transaction: everything but the Squads execute and compute budget. */
function deliveryOf(tx: Transaction): Instruction[] {
  return kitInstructionsOf(tx).filter((ix) => ix.programAddress !== SQUADS_PROGRAM && ix.programAddress !== COMPUTE_BUDGET_PROGRAM);
}
/** Message version from its first byte (0x80 | version); legacy messages are not expected here. */
function versionOf(tx: Transaction): 0 | 1 {
  const b = tx.messageBytes[0]!;
  const v = b & 0x80 ? b & 0x7f : -1;
  if (v !== 0 && v !== 1) throw new Error(`unexpected message version byte 0x${b.toString(16)}`);
  return v;
}
type LookupTables = Parameters<typeof compressTransactionMessageUsingAddressLookupTables>[1];
type Shape = { version: 0 | 1; tables?: LookupTables };

/** v1: the compute limit lives in the message config. v0: a ComputeBudget SetComputeUnitLimit instruction. */
function compile(shape: Shape, feePayer: Address, lifetime: Lifetime, ixs: readonly Instruction[]): Transaction {
  if (shape.version === 1) {
    return compileTransaction(pipe(createTransactionMessage({ version: 1 }),
      (m) => setTransactionMessageFeePayer(feePayer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
      (m) => setTransactionMessageConfig({ computeUnitLimit: CU_LIMIT, loadedAccountsDataSizeLimit: LOADED_DATA_LIMIT }, m),
      (m) => appendTransactionMessageInstructions(ixs, m))) as Transaction;
  }
  const v0 = pipe(createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayer(feePayer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(lifetime, m),
    (m) => setTransactionMessageComputeUnitLimit(CU_LIMIT, m),
    (m) => appendTransactionMessageInstructions(ixs, m));
  return compileTransaction(shape.tables === undefined ? v0 : compressTransactionMessageUsingAddressLookupTables(v0, shape.tables)) as Transaction;
}

interface SizeRow { variant: string; shape: Shape | null; bytes: number | null; limit: number; fits: boolean; note?: string }
function measure(variant: string, shape: Shape, build: () => Transaction): SizeRow {
  try {
    const tx = build();
    const bytes = getTransactionSize(tx);
    const limit = getTransactionSizeLimit(tx);
    return { variant, shape, bytes, limit, fits: bytes <= limit };
  } catch (e) { return { variant, shape, bytes: null, limit: shape.version === 1 ? 4096 : 1232, fits: false, note: `could not compile: ${errText(e)}` }; }
}

/** The send failed: which kind of failure was it? */
function failureKind(text: string): "size" | "compute" | "other" {
  if (/exceeded CUs|ComputationalBudgetExceeded|compute budget|exceeded maximum compute/i.test(text)) return "compute";
  if (/too large|exceeds.*size|packet|TRANSACTION_TOO_LARGE/i.test(text)) return "size";
  return "other";
}

try {
  await initializePoseidon();
  const connection = new Connection(rpcUrl(NET), "confirmed");
  const client = ringsClient(NET);
  const payer = await actor("payer", loadSecret(env("PAYER_KEYPAIR")));
  const member = await memberActor();
  const dealer = await actor("dealer", loadSecret("evidence/dealer-keypair.json"));
  const multisigPda = new PublicKey(state.multisig!);
  const vaultPda = new PublicKey(state.vault!);
  const vaultAddr = address(state.vault!);
  const mintAddr = address(state.testStockMint!);
  const dealerAddr = dealer.signer.address;
  const executor: KeyPairSigner = member.signer; // "a member executes": the second club member, not the dealer

  const dealerShielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(dealer.seed.slice())));
  const dealerKeys = LocalKeys.fromKeypair(dealerShielded, client.proofService);
  const dealerWallet = new Wallet({ identity: dealerShielded.shieldedAddress() });
  const clubViewing = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(Uint8Array.from(Buffer.from(state.clubViewingSeedHex!, "hex")))));
  const vaultShielded = ShieldedPda.withViewingKey(vaultAddr, ProgramOwner.nullifierKey(), clubViewing.viewingKey().clone()).shieldedAddress();
  const vaultKeys = LocalKeys.fromKeys({ address: vaultShielded, viewingKeys: [clubViewing.viewingKey().clone()], nullifierKey: ProgramOwner.nullifierKey() }, client.proofService);
  const vaultWallet = new Wallet({ identity: vaultShielded });

  const syncBoth = async (requireSlot?: bigint) => {
    const config = { ...(requireSlot === undefined ? {} : { requireSlot }), retry: PATIENT_POLL };
    await syncWallet({ client, wallet: dealerWallet, keys: dealerKeys, config });
    await syncWallet({ client, wallet: vaultWallet, keys: vaultKeys, config });
  };
  const balances = () => ({ vaultLamports: balanceOf(vaultWallet, SOL_MINT), vaultTSPYx: balanceOf(vaultWallet, mintAddr),
    dealerLamports: balanceOf(dealerWallet, SOL_MINT), dealerTSPYx: balanceOf(dealerWallet, mintAddr) });

  /** A fresh dealer wallet, synced now: its private tSPYx (no notes held by earlier builds). */
  const freshDealer = async () => {
    const w = new Wallet({ identity: dealerShielded.shieldedAddress() });
    await syncWallet({ client, wallet: w, keys: dealerKeys, config: { requireSlot: BigInt(await connection.getSlot("confirmed")), retry: PATIENT_POLL } });
    return w;
  };
  const sendExpectingRefusal = async (tx: Transaction, skipPreflight: boolean) => {
    try {
      const sig = await send(tx, skipPreflight);
      const st = await waitFor(sig, 45_000);
      return { refused: !(st !== null && st.err === null), signature: sig, onChain: st === null ? "not seen (dropped)" : { slot: st.slot, err: st.err } };
    } catch (e) { return { refused: true, rpcRefusal: errText(e).slice(0, 1500) }; }
  };

  /** Check C on the delivery inside `source` (a combined transaction, or a delivery built by the SDK). */
  const checkC = async (source: Transaction, from: string) => {
    const version = versionOf(source);
    const ixs = deliveryOf(source);
    if (ixs.length === 0) throw new Error(`no delivery instruction in ${from}`);
    const life = await latestBlockhash();
    // Control: exactly what the dealer would send itself. Simulated with signature checks on; never sent.
    const control = await simulate(await signTransaction([dealer.signer.keyPair], compile({ version }, dealerAddr, life, ixs)), true);
    const dealerInAccounts = ixs.some((ix) => (ix.accounts ?? []).some((a) => a.address === dealerAddr));
    const forms: Record<string, Instruction[]> = {
      // the member can't sign for anyone else, so every signer in the delivery becomes a plain account
      dealerKeptNotSigner: ixs.map((ix) => ({ ...ix, accounts: (ix.accounts ?? []).map((a) => ({ ...a, role: downgradeRoleToNonSigner(a.role) })) })),
      dealerReplacedByMember: ixs.map((ix) => ({ ...ix, accounts: (ix.accounts ?? []).map((a) => (a.address === dealerAddr ? { ...a, address: executor.address } : { ...a, role: downgradeRoleToNonSigner(a.role) })) })),
    };
    const before = balanceOf(await freshDealer(), mintAddr);
    const attempts: Record<string, unknown> = {};
    let allRefused = true;
    for (const [name, formIxs] of Object.entries(forms)) {
      const tx = await signTransaction([executor.keyPair], compile({ version }, executor.address, life, formIxs));
      const simulation = await simulate(tx);
      const outcome = await sendExpectingRefusal(tx, false);
      allRefused &&= outcome.refused;
      attempts[name] = { simulation, ...outcome };
    }
    const after = balanceOf(await freshDealer(), mintAddr);
    return { from, version, deliveryInstructions: ixs.length, dealerInDeliveryAccounts: dealerInAccounts,
      control: { ...control, notesAndProofStillGood: control.err === null }, attempts,
      dealerTSPYxBefore: before, dealerTSPYxAfter: after, dealerKeptTSPYx: after === before,
      conclusive: control.err === null, refused: allRefused && after === before };
  };

  if (ONLY === "C") {
    const fromEvidence = () => {
      const path = "evidence/t9-atomic-settlement.json";
      if (!existsSync(path)) return undefined;
      const steps = (JSON.parse(readFileSync(path, "utf8")) as { steps?: { step?: string; signature?: unknown }[] }).steps ?? [];
      const b = steps.find((st) => typeof st.step === "string" && st.step.startsWith("attack B:") && typeof st.signature === "string");
      return b?.signature as string | undefined;
    };
    const sourceSig = process.env.T9_C_SOURCE_SIG || fromEvidence(); // `||`: an empty T9_C_SOURCE_SIG= line must also fall back
    const runs: Record<string, unknown>[] = [];
    let result: Awaited<ReturnType<typeof checkC>> | undefined;
    if (sourceSig !== undefined) {
      result = await checkC(await getWireTx(sourceSig), explorer(sourceSig, NET));
      runs.push(result);
      ev.step("check C on the delivery inside the combined transaction on chain", result);
    }
    if (result === undefined || !result.conclusive) {
      const w = await freshDealer(); // synced before building, so no stale or held notes
      const delivery = await buildTransferTransaction({ client, wallet: w, keys: dealerKeys, feePayer: dealerAddr, recipient: vaultAddr, asset: mintAddr, amount: DELIVER });
      result = await checkC(delivery, "fresh delivery built by the dealer after a sync (not sent by the dealer)");
      runs.push(result);
      ev.step("check C on a fresh delivery", result);
    }
    if (!result.conclusive) ev.finish("BLOCKED", "The control (the dealer sending its own delivery) did not simulate, so a refusal says nothing about the dealer's signature.", { runs });
    if (result.refused) ev.finish("PASS", "Without the dealer's signature the network refused the dealer's delivery in both forms (dealer kept as a non-signer, dealer replaced by the member), while the same delivery signed by the dealer simulated cleanly. The dealer kept its tSPYx.", { runs });
    ev.finish("FAIL", "A member could send the dealer's delivery without the dealer's signature: atomic settlement is unsafe as built.", { runs });
  }

  await syncBoth();
  const before = balances();
  ev.step("private balances before", { ...before, paying: PAY, delivering: DELIVER });
  if (before.vaultLamports < 2n * PAY) ev.finish("BLOCKED", `Vault has ${before.vaultLamports} private lamports, needs ${2n * PAY} (payment + attack B). Top it up with T4.`);
  if (before.dealerTSPYx < 2n * DELIVER) ev.finish("BLOCKED", `Dealer has ${before.dealerTSPYx} private tSPYx units, needs ${2n * DELIVER}.`);

  /** The dealer's own Rings delivery of tSPYx to the vault (fee payer: the dealer). */
  const buildDelivery = async () => {
    const delivery = await buildTransferTransaction({ client, wallet: dealerWallet, keys: dealerKeys, feePayer: dealerAddr,
      recipient: vaultAddr, asset: mintAddr, amount: DELIVER });
    return { delivery, deliveryIxs: kitInstructionsOf(delivery) };
  };
  /** The dealer's half: its delivery, plus the Squads execute of proposal `index` that a member will sign. */
  const dealerBuilds = async (index: bigint) => {
    const { delivery, deliveryIxs } = await buildDelivery();
    const { instruction, lookupTableAccounts } = await multisig.instructions.vaultTransactionExecute({ connection, multisigPda,
      transactionIndex: index, member: new PublicKey(executor.address) });
    if (lookupTableAccounts.length > 0) throw new Error("the proposal's execute needs lookup tables; not expected for a single Rings transfer");
    return { delivery, deliveryIxs, executeIx: kitIx(instruction) };
  };

  // ================= 1–2. proposal approved, not executed; dealer reads it =================
  const pay1 = await buildTransferTransaction({ client, wallet: vaultWallet, keys: vaultKeys, feePayer: vaultAddr, recipient: dealerAddr, amount: PAY });
  const p1 = await proposeAndApprove(connection, multisigPda, vaultPda, instructionsOf(pay1), [payer.web3, member.web3]);
  ev.step("club proposal approved by both members, not executed", { index: p1.index, createPath: p1.createPath,
    approvals: p1.approveSigs.map((s) => explorer(s, NET)) });
  const read1 = await readApprovedPayment(connection, multisigPda, p1.index, dealerWallet, dealerKeys);
  ev.step("dealer read the approved payment (T7)", { ...read1 });
  if (read1.proposalStatus !== "Approved" || read1.seen !== PAY) ev.finish("FAIL", `other: the dealer's read did not match (status ${read1.proposalStatus}, saw ${read1.seen}, expected ${PAY}).`, { read1 });

  // ================= 3. the combined transaction: sizes =================
  const b1 = await dealerBuilds(p1.index);
  const lifetime = await latestBlockhash();
  const all = [b1.executeIx, ...b1.deliveryIxs];
  const programs = new Set(all.map((ix) => ix.programAddress));
  // Top-level program ids must stay static keys; every other non-signer account may sit in a table.
  const lookupable = (ixs: readonly Instruction[]) => [...new Set(ixs.flatMap((ix) => (ix.accounts ?? [])
    .filter((a) => !isSignerRole(a.role) && !programs.has(a.address)).map((a) => a.address)))];
  const table = address(Keypair.generate().publicKey.toBase58()); // size doesn't depend on the table's address
  const sizes: SizeRow[] = [
    measure("v1 (the SDK's format), compute limit in message config", { version: 1 }, () => compile({ version: 1 }, dealerAddr, lifetime, all)),
    { variant: "v1 + address lookup table", shape: null, bytes: null, limit: 4096, fits: false,
      note: "not possible: a version 1 message carries no address table lookups (kit: V1TransactionMessage = InstructionWithoutLookupTables)" },
    measure("v0, ComputeBudget SetComputeUnitLimit instruction", { version: 0 }, () => compile({ version: 0 }, dealerAddr, lifetime, all)),
  ];
  const squadsTables: LookupTables = { [table]: lookupable([b1.executeIx]) };
  const allTables: LookupTables = { [table]: lookupable(all) };
  sizes.push(measure(`v0 + lookup table of the Squads execute accounts (${squadsTables[table]!.length})`, { version: 0, tables: squadsTables },
    () => compile({ version: 0, tables: squadsTables }, dealerAddr, lifetime, all)));
  sizes.push(measure(`v0 + lookup table of every non-signer account (${allTables[table]!.length})`, { version: 0, tables: allTables },
    () => compile({ version: 0, tables: allTables }, dealerAddr, lifetime, all)));
  const parts = {
    deliveryAloneAsBuiltBySdk: getTransactionSize(b1.delivery),
    executeAloneV1: getTransactionSize(compile({ version: 1 }, executor.address, lifetime, [b1.executeIx])),
    executeAloneV0: getTransactionSize(compile({ version: 0 }, executor.address, lifetime, [b1.executeIx])),
    deliveryInstructions: b1.deliveryIxs.map((ix) => ({ program: ix.programAddress, accounts: ix.accounts?.length ?? 0, dataBytes: ix.data?.length ?? 0 })),
    executeAccounts: b1.executeIx.accounts?.length ?? 0,
  };
  ev.step("serialized sizes", { sizes: sizes.map(({ shape: _s, ...r }) => r), parts });

  // Only variants that need no on-chain table are sent. A v0 table variant can only fit when v1 already
  // does (v1's limit is 4096 B vs 1232 B, and a table saves at most 31 B per account), so none is created.
  const chosen = sizes.find((r) => r.fits && r.shape !== null && r.shape.tables === undefined);
  if (chosen === undefined) {
    const tableFit = sizes.find((r) => r.fits);
    ev.finish("FAIL", tableFit
      ? `size: only "${tableFit.variant}" fits (${tableFit.bytes}/${tableFit.limit} B); this spike does not create lookup tables. Keep dealer-first.`
      : `size: no variant fits. Smallest: ${Math.min(...sizes.flatMap((r) => (r.bytes === null ? [] : [r.bytes])))} B. Keep dealer-first with a per-buy size cap.`,
      { sizes: sizes.map(({ shape: _s, ...r }) => r), parts });
  }
  const shape = chosen.shape!;
  const combined = compile(shape, dealerAddr, lifetime, all);

  // ================= compute =================
  const compute = {
    combined: await simulate(combined),
    deliveryAlone: await simulate(b1.delivery),
    executeAlone: await simulate(compile(shape, executor.address, lifetime, [b1.executeIx])),
    limit: CU_LIMIT,
  };
  ev.step("simulated compute (sigVerify off)", compute);

  // ================= 4. dealer partially signs, member co-signs =================
  const dealerSigned = await partiallySignTransaction([dealer.signer.keyPair], combined);
  const dealerSig = dealerSigned.signatures[dealerAddr];
  if (!dealerSig) throw new Error("dealer signature missing after partial signing");
  const signed = await signTransaction([executor.keyPair], dealerSigned);
  const dealerSigValidOnCombined = await verifySignature(dealer.signer.keyPair.publicKey, dealerSig, combined.messageBytes);

  /** Reuses the dealer's signature on a message with instructions removed; `cosigners` sign what's left. */
  const forge = async (ixs: readonly Instruction[], cosigners: KeyPairSigner[]) => {
    const stripped = compile(shape, dealerAddr, lifetime, ixs);
    const withDealerSig = { ...stripped, signatures: { ...stripped.signatures, [dealerAddr]: dealerSig } } as Transaction;
    const tx = cosigners.length > 0 ? await partiallySignTransaction(cosigners.map((s) => s.keyPair), withDealerSig) : withDealerSig;
    const dealerSigValid = await verifySignature(dealer.signer.keyPair.publicKey, dealerSig, stripped.messageBytes);
    return { dealerSigValidOnStrippedMessage: dealerSigValid, ...(await sendExpectingRefusal(tx, false)) };
  };
  // A1 / A2 run before the honest send, while the proposal and the dealer's notes are both live.
  const attackA1 = await forge([b1.executeIx], [executor]);
  ev.step("attack A1: delivery removed, dealer's signature reused", attackA1);
  const attackA2 = await forge(b1.deliveryIxs, []);
  ev.step("attack A2: execute removed (club takes delivery without paying), dealer's signature reused", attackA2);
  const attackC = await checkC(signed, "the signed combined transaction, before it is sent");
  ev.step("attack C: delivery lifted out of the combined message, member as fee payer, no dealer signature", attackC);

  // ================= honest send =================
  let sig1: string;
  try { sig1 = await send(signed, false); }
  catch (e) {
    const text = errText(e);
    ev.finish("FAIL", `${failureKind(text)}: the combined transaction was refused: ${text.slice(0, 600)}`, { sizes: sizes.map(({ shape: _s, ...r }) => r), parts, compute, attackA1, attackA2, attackC });
  }
  const st1 = await waitFor(sig1);
  if (st1 === null || st1.err !== null) {
    const text = st1 === null ? "not seen within 60 s" : JSON.stringify(st1.err);
    ev.finish("FAIL", `${failureKind(text)}: the combined transaction did not land: ${text}`, { combined: explorer(sig1, NET), sizes: sizes.map(({ shape: _s, ...r }) => r), parts, compute, attackA1, attackA2, attackC });
  }
  ev.step("combined transaction landed", { tx: explorer(sig1, NET), variant: chosen.variant, bytes: chosen.bytes });
  const slot1 = await client.confirmTransaction(sig1 as never);
  await syncBoth(slot1);
  const after1 = balances();
  const rec1 = await getTx(sig1);
  const keys1 = rec1 ? [...rec1.transaction.message.accountKeys, ...(rec1.meta.loadedAddresses?.writable ?? []), ...(rec1.meta.loadedAddresses?.readonly ?? [])] : [];
  const landed = {
    computeUnitsConsumed: rec1?.meta.computeUnitsConsumed ?? null, feeLamports: rec1?.meta.fee ?? null,
    mintInAccounts: keys1.includes(mintAddr), tokenBalanceChanges: (rec1?.meta.preTokenBalances?.length ?? 0) + (rec1?.meta.postTokenBalances?.length ?? 0),
  };
  const deltas = {
    vaultTSPYx: after1.vaultTSPYx - before.vaultTSPYx, vaultLamports: after1.vaultLamports - before.vaultLamports,
    dealerTSPYx: after1.dealerTSPYx - before.dealerTSPYx, dealerLamports: after1.dealerLamports - before.dealerLamports,
  };
  ev.step("private balances after (synced at the landing slot)", { ...after1, deltas, landed });
  const bothLegs = deltas.vaultTSPYx === DELIVER && deltas.dealerTSPYx === -DELIVER && deltas.dealerLamports === PAY && -deltas.vaultLamports >= PAY;

  // ================= attack B: club spends its notes before the combined transaction is sent =================
  let attackB: Record<string, unknown>;
  const snapshot = serializeWallet(vaultWallet);
  const pay2 = await buildTransferTransaction({ client, wallet: vaultWallet, keys: vaultKeys, feePayer: vaultAddr, recipient: dealerAddr, amount: PAY });
  // Built from the same wallet state, so the SDK picks the same notes; checked below by nullifier.
  const spendFirst = await buildTransferTransaction({ client, wallet: deserializeWallet(snapshot), keys: vaultKeys, feePayer: vaultAddr, recipient: vaultAddr, amount: PAY });
  const shared = ringsNullifiers(pay2).filter((n) => ringsNullifiers(spendFirst).includes(n));
  if (shared.length === 0) {
    attackB = { ran: false, reason: "the payment and the club's own transfer picked different notes, so the conflict could not be set up; rerun after merging the vault's notes" };
  } else {
    const p2 = await proposeAndApprove(connection, multisigPda, vaultPda, instructionsOf(pay2), [payer.web3, member.web3]);
    const read2 = await readApprovedPayment(connection, multisigPda, p2.index, dealerWallet, dealerKeys);
    const b2 = await dealerBuilds(p2.index);
    const combined2 = await signTransaction([executor.keyPair], await partiallySignTransaction([dealer.signer.keyPair],
      compile(shape, dealerAddr, await latestBlockhash(), [b2.executeIx, ...b2.deliveryIxs])));
    ev.step("attack B set up: second proposal approved and read, combined transaction signed, not sent", { index: p2.index, seen: read2.seen, sharedNullifiers: shared.length });
    const spent = await runAsVault(connection, multisigPda, vaultPda, instructionsOf(spendFirst), [payer.web3, member.web3], Date.now());
    ev.step("club spent the same notes first (vault → vault)", { execute: explorer(spent.executeSig, NET) });
    const outcome = await sendExpectingRefusal(combined2, true); // skip preflight so a failure lands on chain as evidence
    const slotB = await client.confirmTransaction(spent.executeSig as never);
    const onChainSlot = typeof outcome.onChain === "object" ? BigInt(outcome.onChain.slot) : 0n;
    await syncBoth(onChainSlot > slotB ? onChainSlot : slotB);
    const afterB = balances();
    attackB = { ran: true, ...outcome, combined: "signature" in outcome && outcome.signature ? explorer(outcome.signature, NET) : null,
      dealerTSPYxBefore: after1.dealerTSPYx, dealerTSPYxAfter: afterB.dealerTSPYx, dealerKeptTSPYx: afterB.dealerTSPYx === after1.dealerTSPYx,
      dealerLamportsUnchanged: afterB.dealerLamports === after1.dealerLamports, vaultTSPYxUnchanged: afterB.vaultTSPYx === after1.vaultTSPYx };
  }
  ev.step("attack B: notes spent before the combined transaction was sent", attackB);

  const verdict = {
    landedAtomically: bothLegs,
    dealerSignatureValidOnCombined: dealerSigValidOnCombined,
    attackA1Failed: attackA1.refused && !attackA1.dealerSigValidOnStrippedMessage,
    attackA2Failed: attackA2.refused && !attackA2.dealerSigValidOnStrippedMessage,
    attackBFailed: attackB.ran === true && attackB.refused === true && attackB.dealerKeptTSPYx === true,
    attackCFailed: attackC.conclusive && attackC.refused,
  };
  const extra = { verdict, combined: explorer(sig1, NET), variant: chosen.variant, sizes: sizes.map(({ shape: _s, ...r }) => r), parts, compute, landed,
    deltas, attackA1, attackA2, attackB, attackC };
  if (Object.values(verdict).every(Boolean))
    ev.finish("PASS", `Payment and delivery settled in one ${chosen.variant.split(" ")[0]} transaction (${chosen.bytes}/${chosen.limit} B, ${landed.computeUnitsConsumed ?? "?"} CU): vault +${DELIVER} tSPYx, dealer +${PAY} lamports, privately. Stripping either half voids the dealer's signature, and spending the club's notes first made the whole transaction fail with the dealer keeping its tSPYx.`, extra);
  if (attackB.ran === false) ev.finish("BLOCKED", `Settled atomically: ${bothLegs}. Attack B could not be set up: ${String(attackB.reason)}`, extra);
  ev.finish("FAIL", "See verdict: which check failed says what to fix.", extra);
} catch (e) { ev.finish("BLOCKED", `Stopped: ${errText(e)}`); }
