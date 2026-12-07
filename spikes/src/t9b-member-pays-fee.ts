// T9b: T9's combined settlement, but as a version 0 transaction whose FEE PAYER IS THE MEMBER.
// Wallets sign v0 today and some won't sign as a co-signer after someone else's fee payer
// (Solflare hangs: docs/REALITY_SPIKES.md), so this is the shape a member's wallet would see:
// "I pay the fee; one other key (the dealer) has already signed".
//
//  1. An approved, unexecuted club payment to the dealer. Reused if one is still good (no new
//     proposal); otherwise ONE new proposal, approved by both members, execution held.
//  2. Dealer reads it (T7) and builds its Rings delivery with the SDK exactly as in T9
//     (feePayer: the dealer). The delivery's instructions are used as built: the dealer stays
//     a signer and stays the account the SDK put in the Rings instruction.
//  3. The combined message: v0, fee payer = the member, ComputeBudget SetComputeUnitLimit,
//     Squads `vaultTransactionExecute` (the member executes), the dealer's delivery.
//     Sizes: v0 without a table, and with three tables (never holding the mint).
//  4. If it only fits with a table, the payer creates one on chain (the app plan: no per-buy PDAs,
//     else every non-signer account), waits for it to activate.
//  5. The dealer signs first, then the member. Simulated with signature checks on (the question:
//     does the dealer's proof still verify when the member is the transaction fee payer?), then sent.
//  6. A1 and A2 on this shape (A2 is sent expecting refusal; A1 is not sent, see below).
//     B and C are not rerun: neither depends on who pays the fee (T9).
//
// Spends T9B_PAY_LAMPORTS (default 500,000) of the vault's private SOL (only if a new proposal is
// needed; a reused one pays what it was built for), T9B_DELIVER_UNITS (default 1,000) of the
// dealer's private tSPYx, the member's fee, and the payer's table rent (if a table is needed).
// T9B_NO_NEW_PROPOSAL=1: never create a proposal; BLOCKED if none can be reused.
import { Connection, PublicKey, AddressLookupTableProgram, type TransactionInstruction } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { address, pipe, createTransactionMessage, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash,
  setTransactionMessageComputeUnitLimit, appendTransactionMessageInstructions, compressTransactionMessageUsingAddressLookupTables,
  compileTransaction, getCompiledTransactionMessageDecoder, getInstructionsFromCompiledTransactionMessage, getTransactionSize,
  getTransactionSizeLimit, partiallySignTransaction, verifySignature, getBase64EncodedWireTransaction, AccountRole, isSignerRole,
  type Address, type Blockhash, type Instruction, type Transaction, type KeyPairSigner } from "@solana/kit";
import { SOL_MINT, Wallet, syncWallet, initializePoseidon } from "@heliuslabs/spr";
import { LocalKeys } from "@heliuslabs/spr/client";
import { ProgramOwner, ShieldedPda } from "@heliuslabs/spr/program";
import { ShieldedKeypair, SigningKey, bytes32 } from "@heliuslabs/spr/keypair";
import { buildTransferTransaction } from "@heliuslabs/spr/wallet";
import { existsSync } from "node:fs";
import { env, rpcUrl, ringsClient, loadSecret, actor, memberActor, instructionsOf, explorer,
  Evidence, loadState, errText, PATIENT_POLL } from "./common.js";
import { proposeAndApprove, sendWeb3 } from "./squads.js";
import { balanceOf, readApprovedPayment, type PaymentRead } from "./dealer-read.js";

const NET = "devnet" as const;
const PAY = BigInt(process.env.T9B_PAY_LAMPORTS || "500000");
const DELIVER = BigInt(process.env.T9B_DELIVER_UNITS || "1000");
const NO_NEW_PROPOSAL = process.env.T9B_NO_NEW_PROPOSAL === "1";
const CU_LIMIT = 1_400_000; // as T9; tightened in the app once its simulations are in
const MEMBER_MIN_LAMPORTS = 1_000_000n; // fees only; a v0 with two signatures costs 10,000
const REUSE_SCAN = 10n; // how many of the newest proposals to look at for one to reuse
const MIN_SECONDS_LEFT = 180; // a reused payment's proof must outlive the run

const ev: Evidence = new Evidence("t9b-member-pays-fee", "Does the combined settlement work as a v0 transaction with the member as fee payer (dealer signs first, then the member)?");
const state = loadState();
if (!state.multisig || !state.vault || !state.clubViewingSeedHex) ev.finish("BLOCKED", "Run T1 first (needs its club, vault and viewing key).");
if (!state.testStockMint || !existsSync("evidence/dealer-keypair.json")) ev.finish("BLOCKED", "Run T6 first (needs the registered dealer and tSPYx).");

// ---------- raw JSON-RPC ----------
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
/** sigVerify on: the real blockhash and every signature are checked. Off: the blockhash is replaced. */
async function simulate(tx: Transaction, sigVerify: boolean) {
  try {
    const r = await rpc<{ value: { err: unknown; unitsConsumed?: number; logs?: string[]; fee?: number } }>("simulateTransaction",
      [wire(tx), { encoding: "base64", sigVerify, replaceRecentBlockhash: !sigVerify, commitment: "confirmed" }]);
    return { err: r.value.err, unitsConsumed: r.value.unitsConsumed ?? null, logTail: r.value.err === null ? [] : (r.value.logs ?? []).slice(-12) };
  } catch (e) { return { err: errText(e), unitsConsumed: null, logTail: [] }; }
}
type TxRecord = { meta: { err: unknown; fee: number; computeUnitsConsumed?: number; loadedAddresses?: { writable: string[]; readonly: string[] };
  preTokenBalances?: unknown[]; postTokenBalances?: unknown[] }; transaction: { message: { accountKeys: string[] } } };
async function getTx(sig: string): Promise<TxRecord | null> {
  for (let i = 0; i < 10; i++) {
    const r = await rpc<TxRecord | null>("getTransaction", [sig, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 1 }]);
    if (r) return r;
    await new Promise((res) => setTimeout(res, 2000));
  }
  return null;
}

// ---------- building ----------
function kitIx(ix: TransactionInstruction): Instruction {
  return {
    programAddress: address(ix.programId.toBase58()),
    accounts: ix.keys.map((k) => ({ address: address(k.pubkey.toBase58()),
      role: k.isSigner ? (k.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER) : (k.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY) })),
    data: Uint8Array.from(ix.data),
  };
}
function kitInstructionsOf(tx: Transaction): Instruction[] {
  return [...getInstructionsFromCompiledTransactionMessage(getCompiledTransactionMessageDecoder().decode(tx.messageBytes))] as Instruction[];
}
type LookupTables = Parameters<typeof compressTransactionMessageUsingAddressLookupTables>[1];

/** v0, ComputeBudget SetComputeUnitLimit first, optionally compressed with `tables`. */
function compileV0(feePayer: Address, lifetime: Lifetime, ixs: readonly Instruction[], tables?: LookupTables): Transaction {
  const m = pipe(createTransactionMessage({ version: 0 }),
    (x) => setTransactionMessageFeePayer(feePayer, x),
    (x) => setTransactionMessageLifetimeUsingBlockhash(lifetime, x),
    (x) => setTransactionMessageComputeUnitLimit(CU_LIMIT, x),
    (x) => appendTransactionMessageInstructions(ixs, x));
  return compileTransaction(tables === undefined ? m : compressTransactionMessageUsingAddressLookupTables(m, tables)) as Transaction;
}
interface SizeRow { variant: string; tableAddresses: number; bytes: number | null; limit: number; fits: boolean; note?: string }
function measure(variant: string, tableAddresses: number, build: () => Transaction): SizeRow {
  try {
    const tx = build();
    const bytes = getTransactionSize(tx);
    const limit = getTransactionSizeLimit(tx);
    return { variant, tableAddresses, bytes, limit, fits: bytes <= limit };
  } catch (e) { return { variant, tableAddresses, bytes: null, limit: 1232, fits: false, note: `could not compile: ${errText(e)}` }; }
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
  const executor: KeyPairSigner = member.signer; // the member executes AND pays the fee

  const memberLamports = BigInt(await connection.getBalance(new PublicKey(executor.address), "confirmed"));
  if (memberLamports < MEMBER_MIN_LAMPORTS) ev.finish("BLOCKED", `The member (${executor.address}) has ${memberLamports} lamports; it pays the fee here and needs ${MEMBER_MIN_LAMPORTS}. Send it devnet SOL.`);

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

  await syncBoth();
  const before = balances();
  ev.step("private balances before", { ...before, delivering: DELIVER, memberLamports });
  if (before.dealerTSPYx < DELIVER) ev.finish("BLOCKED", `Dealer has ${before.dealerTSPYx} private tSPYx units, needs ${DELIVER}.`);

  const executeIxOf = async (index: bigint) => {
    const { instruction, lookupTableAccounts } = await multisig.instructions.vaultTransactionExecute({ connection, multisigPda,
      transactionIndex: index, member: new PublicKey(executor.address) });
    if (lookupTableAccounts.length > 0) throw new Error("the proposal's execute needs lookup tables; not expected for a single Rings transfer");
    return kitIx(instruction);
  };

  // ================= 1. an approved, unexecuted payment: reuse one if it still works =================
  const reuse = async (): Promise<{ index: bigint; read: PaymentRead; tried: unknown[] } | { index: null; tried: unknown[] }> => {
    const ms = await multisig.accounts.Multisig.fromAccountAddress(connection, multisigPda);
    const newest = BigInt(ms.transactionIndex.toString());
    const tried: unknown[] = [];
    for (let i = newest; i > 0n && i > newest - REUSE_SCAN; i--) {
      try {
        const read = await readApprovedPayment(connection, multisigPda, i, dealerWallet, dealerKeys);
        if (read.proposalStatus !== "Approved" || read.seen <= 0n || read.secondsToExpiry < MIN_SECONDS_LEFT) {
          tried.push({ index: i, status: read.proposalStatus, seen: read.seen, secondsToExpiry: read.secondsToExpiry, usable: false });
          continue;
        }
        // The payment's notes may have been spent since (T9's attack B did exactly that): the execute alone must simulate.
        const sim = await simulate(compileV0(executor.address, await latestBlockhash(), [await executeIxOf(i)]), false);
        tried.push({ index: i, status: read.proposalStatus, seen: read.seen, secondsToExpiry: read.secondsToExpiry, executeSimulation: sim, usable: sim.err === null });
        if (sim.err === null) return { index: i, read, tried };
      } catch (e) { tried.push({ index: i, usable: false, why: errText(e).slice(0, 200) }); }
    }
    return { index: null, tried };
  };
  const found = await reuse();
  ev.step("looked for an approved, unexecuted payment to reuse", { tried: found.tried });
  let index: bigint;
  let paid: bigint;
  let newProposal = false;
  if (found.index !== null) {
    index = found.index;
    paid = found.read.seen;
    ev.step("reusing proposal (no new proposal)", { index, seen: paid, secondsToExpiry: found.read.secondsToExpiry });
  } else {
    if (NO_NEW_PROPOSAL) ev.finish("BLOCKED", "No approved, unexecuted payment could be reused and T9B_NO_NEW_PROPOSAL=1.", { tried: found.tried });
    if (before.vaultLamports < PAY) ev.finish("BLOCKED", `Vault has ${before.vaultLamports} private lamports, needs ${PAY}. Top it up with T4.`);
    const pay = await buildTransferTransaction({ client, wallet: vaultWallet, keys: vaultKeys, feePayer: vaultAddr, recipient: dealerAddr, amount: PAY });
    const p = await proposeAndApprove(connection, multisigPda, vaultPda, instructionsOf(pay), [payer.web3, member.web3]);
    ev.step("none reusable: one new proposal, approved by both members, not executed", { index: p.index, createPath: p.createPath,
      approvals: p.approveSigs.map((s) => explorer(s, NET)) });
    const read = await readApprovedPayment(connection, multisigPda, p.index, dealerWallet, dealerKeys);
    ev.step("dealer read the approved payment (T7)", { ...read });
    if (read.proposalStatus !== "Approved" || read.seen !== PAY) ev.finish("FAIL", `other: the dealer's read did not match (status ${read.proposalStatus}, saw ${read.seen}, expected ${PAY}).`, { read });
    index = p.index;
    paid = PAY;
    newProposal = true;
  }

  // ================= 2. the dealer's delivery, exactly as the SDK builds it =================
  const delivery = await buildTransferTransaction({ client, wallet: dealerWallet, keys: dealerKeys, feePayer: dealerAddr,
    recipient: vaultAddr, asset: mintAddr, amount: DELIVER });
  const deliveryIxs = kitInstructionsOf(delivery);
  const deliveryShape = deliveryIxs.map((ix) => ({ program: ix.programAddress, accounts: ix.accounts?.length ?? 0, dataBytes: ix.data?.length ?? 0,
    dealerRole: (ix.accounts ?? []).filter((a) => a.address === dealerAddr).map((a) => AccountRole[a.role]) }));
  const dealerSignsDelivery = deliveryIxs.some((ix) => (ix.accounts ?? []).some((a) => a.address === dealerAddr && isSignerRole(a.role)));
  ev.step("dealer built its delivery with the SDK (feePayer: the dealer), used unchanged", { deliveryShape, dealerSignsDelivery,
    sdkTransactionBytes: getTransactionSize(delivery) });
  if (!dealerSignsDelivery) ev.finish("FAIL", "other: the SDK's delivery does not name the dealer as a signer, so nothing would bind the dealer in this shape.", { deliveryShape });
  const executeIx = await executeIxOf(index);
  const all = [executeIx, ...deliveryIxs];

  // ================= 3. sizes (v0, member pays) =================
  const lifetime0 = await latestBlockhash();
  const programs = new Set([...all.map((ix) => ix.programAddress), address("ComputeBudget111111111111111111111111111111")]);
  const nonSigners = (ixs: readonly Instruction[]) => [...new Set(ixs.flatMap((ix) => (ix.accounts ?? [])
    .filter((a) => !isSignerRole(a.role) && !programs.has(a.address)).map((a) => a.address)))];
  const [txPda] = multisig.getTransactionPda({ multisigPda, index });
  const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex: index });
  const perBuy = new Set([address(txPda.toBase58()), address(proposalPda.toBase58())]);
  const candidates = {
    appPlan: nonSigners(all).filter((a) => !perBuy.has(a)), // one table per club, built at setup: no per-buy PDAs
    allNonSigners: nonSigners(all),
    squadsExecuteOnly: nonSigners([executeIx]),
  };
  // Privacy rule for tables: never a mint (T9 named none; checked, not assumed).
  for (const [name, list] of Object.entries(candidates)) if (list.includes(mintAddr)) ev.finish("FAIL", `other: the ${name} table would hold the mint.`);
  const fakeTable = address(PublicKey.unique().toBase58()); // size doesn't depend on the table's address
  const sizes: SizeRow[] = [
    measure("v0, member pays, no lookup table", 0, () => compileV0(executor.address, lifetime0, all)),
    measure("v0 + table: app plan (no per-buy proposal PDAs)", candidates.appPlan.length, () => compileV0(executor.address, lifetime0, all, { [fakeTable]: candidates.appPlan })),
    measure("v0 + table: every non-signer account", candidates.allNonSigners.length, () => compileV0(executor.address, lifetime0, all, { [fakeTable]: candidates.allNonSigners })),
    measure("v0 + table: Squads execute accounts only", candidates.squadsExecuteOnly.length, () => compileV0(executor.address, lifetime0, all, { [fakeTable]: candidates.squadsExecuteOnly })),
  ];
  ev.step("serialized sizes (member as fee payer)", { sizes, deliveryAloneAsBuiltBySdk: getTransactionSize(delivery), executeAccounts: executeIx.accounts?.length ?? 0 });

  // ================= 4. the table, only if needed =================
  let tables: LookupTables | undefined;
  let tableInfo: Record<string, unknown> = { created: false };
  const maybeChosen = sizes[0]!.fits ? sizes[0]! : sizes.slice(1, 3).find((r) => r.fits);
  if (maybeChosen === undefined) ev.finish("FAIL", `size: no v0 variant fits even with a table. Smallest: ${Math.min(...sizes.flatMap((r) => (r.bytes === null ? [] : [r.bytes])))} B.`, { sizes });
  const chosen: SizeRow = maybeChosen;
  if (chosen !== sizes[0]) {
    const contents = chosen === sizes[1] ? candidates.appPlan : candidates.allNonSigners;
    const recentSlot = await connection.getSlot("finalized");
    const [createIx, tablePk] = AddressLookupTableProgram.createLookupTable({ authority: payer.web3.publicKey, payer: payer.web3.publicKey, recentSlot });
    const extendIx = AddressLookupTableProgram.extendLookupTable({ authority: payer.web3.publicKey, payer: payer.web3.publicKey, lookupTable: tablePk,
      addresses: contents.map((a) => new PublicKey(a)) });
    const made = await sendWeb3(connection, [createIx, extendIx], [payer.web3]);
    // A table can be used from the slot after its last extension.
    let onChain: Address[] = [];
    for (let i = 0; i < 30; i++) {
      const t = (await connection.getAddressLookupTable(tablePk, { commitment: "confirmed" })).value;
      const slot = await connection.getSlot("confirmed");
      if (t !== null && t.state.addresses.length === contents.length && slot > Number(t.state.lastExtendedSlot)) {
        onChain = t.state.addresses.map((k) => address(k.toBase58()));
        break;
      }
      await new Promise((res) => setTimeout(res, 1000));
    }
    if (onChain.length !== contents.length) ev.finish("BLOCKED", "The lookup table did not become usable within 30 s.", { table: tablePk.toBase58(), create: explorer(made.signature, NET) });
    if (onChain.includes(mintAddr)) ev.finish("FAIL", "other: the lookup table on chain holds the mint.");
    tables = { [address(tablePk.toBase58())]: onChain };
    tableInfo = { created: true, variant: chosen.variant, table: tablePk.toBase58(), addresses: onChain, holdsMint: false, create: explorer(made.signature, NET) };
    ev.step("lookup table created and active (payer is authority; no mint)", tableInfo);
  }

  // ================= 5. dealer signs first, then the member; simulate, then send =================
  const lifetime = await latestBlockhash();
  const combined = compileV0(executor.address, lifetime, all, tables);
  const combinedBytes = getTransactionSize(combined);
  const signerOrder = Object.keys(combined.signatures);
  ev.step("combined message", { bytes: combinedBytes, limit: getTransactionSizeLimit(combined), signerOrder, feePayer: signerOrder[0] });
  if (signerOrder[0] !== executor.address) ev.finish("FAIL", "other: the member is not the fee payer of the compiled message.", { signerOrder });

  const computeUnsigned = await simulate(combined, false);
  ev.step("simulated compute (unsigned, sigVerify off)", { ...computeUnsigned, limit: CU_LIMIT });

  const dealerSigned = await partiallySignTransaction([dealer.signer.keyPair], combined);
  const dealerSig = dealerSigned.signatures[dealerAddr];
  if (!dealerSig) throw new Error("dealer signature missing after partial signing");
  const signed = await partiallySignTransaction([executor.keyPair], dealerSigned);
  const dealerSigValidOnCombined = await verifySignature(dealer.signer.keyPair.publicKey, dealerSig, combined.messageBytes);

  // The question: does the dealer's proof still verify when the member pays the fee? Signatures checked, real blockhash.
  const preflight = await simulate(signed, true);
  ev.step("simulated, both signatures, sigVerify on (before sending)", { ...preflight });

  // ================= 6. strip checks on this shape, before the honest send =================
  // A2: execute removed (club takes delivery without paying), dealer's signature reused. Sent, expecting refusal.
  const stripped2 = compileV0(executor.address, lifetime, deliveryIxs, tables);
  const forged2 = await partiallySignTransaction([executor.keyPair], { ...stripped2, signatures: { ...stripped2.signatures, [dealerAddr]: dealerSig } } as Transaction);
  const dealerSigValidA2 = await verifySignature(dealer.signer.keyPair.publicKey, dealerSig, stripped2.messageBytes);
  let attackA2: Record<string, unknown>;
  try {
    const sig = await send(forged2, false);
    const st = await waitFor(sig, 45_000);
    attackA2 = { refused: !(st !== null && st.err === null), signature: sig, onChain: st === null ? "not seen (dropped)" : { slot: st.slot, err: st.err } };
  } catch (e) { attackA2 = { refused: true, rpcRefusal: errText(e).slice(0, 1500) }; }
  attackA2 = { dealerSigValidOnStrippedMessage: dealerSigValidA2, ...attackA2 };
  ev.step("attack A2: execute removed, dealer's signature reused, member pays", attackA2);
  // A1: delivery removed. Without the delivery the dealer is not a signer at all, so its signature has no slot:
  // what is left is the member executing the club's own approved proposal, which Squads lets any member with
  // execute permission do in every shape (dealer-first included). It would pay the dealer with no delivery and
  // use up this proposal, so it is checked (signature, simulation) but NOT sent.
  const stripped1 = compileV0(executor.address, lifetime, [executeIx], tables);
  const attackA1 = {
    dealerIsRequiredSigner: dealerAddr in stripped1.signatures,
    dealerSigValidOnStrippedMessage: await verifySignature(dealer.signer.keyPair.publicKey, dealerSig, stripped1.messageBytes),
    simulationUnsigned: await simulate(stripped1, false),
    sent: false,
    note: "member-only execute of an approved proposal: possible in every shape, harms only the club, needs no dealer signature",
  };
  ev.step("attack A1: delivery removed (checked, not sent)", attackA1);

  if (preflight.err !== null) {
    const proofBindsFeePayer = JSON.stringify(preflight.err).includes("7008");
    ev.finish("FAIL", proofBindsFeePayer
      ? "The dealer's proof does not verify when the member is the transaction fee payer (Rings Custom 7008): the member can't pay the fee in this shape."
      : `other: the signed combined transaction did not simulate: ${JSON.stringify(preflight.err)}`,
      { index, newProposal, sizes, tableInfo, combinedBytes, computeUnsigned, preflight, attackA1, attackA2 });
  }

  const sig1 = await send(signed, false);
  const st1 = await waitFor(sig1);
  if (st1 === null || st1.err !== null) {
    ev.finish("FAIL", `the combined transaction did not land: ${st1 === null ? "not seen within 60 s" : JSON.stringify(st1.err)}`,
      { combined: explorer(sig1, NET), index, newProposal, sizes, tableInfo, preflight, attackA1, attackA2 });
  }
  ev.step("combined transaction landed (member paid the fee)", { tx: explorer(sig1, NET), bytes: combinedBytes });
  const slot1 = await client.confirmTransaction(sig1 as never);
  await syncBoth(slot1);
  const after = balances();
  const rec = await getTx(sig1);
  const keys = rec ? [...rec.transaction.message.accountKeys, ...(rec.meta.loadedAddresses?.writable ?? []), ...(rec.meta.loadedAddresses?.readonly ?? [])] : [];
  const memberAfter = BigInt(await connection.getBalance(new PublicKey(executor.address), "confirmed"));
  const landed = {
    computeUnitsConsumed: rec?.meta.computeUnitsConsumed ?? null, feeLamports: rec?.meta.fee ?? null,
    feePayerOnChain: rec?.transaction.message.accountKeys[0] ?? null,
    mintInAccounts: keys.includes(mintAddr), tokenBalanceChanges: (rec?.meta.preTokenBalances?.length ?? 0) + (rec?.meta.postTokenBalances?.length ?? 0),
    memberLamportsSpent: memberLamports - memberAfter,
  };
  const deltas = {
    vaultTSPYx: after.vaultTSPYx - before.vaultTSPYx, vaultLamports: after.vaultLamports - before.vaultLamports,
    dealerTSPYx: after.dealerTSPYx - before.dealerTSPYx, dealerLamports: after.dealerLamports - before.dealerLamports,
  };
  ev.step("private balances after (synced at the landing slot)", { ...after, deltas, landed });

  const verdict = {
    landedAtomically: deltas.vaultTSPYx === DELIVER && deltas.dealerTSPYx === -DELIVER && deltas.dealerLamports === paid,
    memberPaidTheFee: landed.feePayerOnChain === executor.address,
    proofVerifiedWithMemberAsFeePayer: preflight.err === null,
    dealerSignatureValidOnCombined: dealerSigValidOnCombined,
    noMintNamed: !landed.mintInAccounts && landed.tokenBalanceChanges === 0,
    attackA2Failed: attackA2.refused === true && dealerSigValidA2 === false,
    attackA1DealerSigNotReusable: attackA1.dealerSigValidOnStrippedMessage === false,
  };
  const extra = { verdict, combined: explorer(sig1, NET), index, newProposal, paid, delivered: DELIVER, sizes, tableInfo, combinedBytes,
    compute: { unsigned: computeUnsigned.unitsConsumed, signedPreflight: preflight.unitsConsumed, landed: landed.computeUnitsConsumed, limit: CU_LIMIT },
    landed, deltas, attackA1, attackA2 };
  if (Object.values(verdict).every(Boolean))
    ev.finish("PASS", `Settled in one v0 transaction with the member as fee payer (${combinedBytes}/1232 B, ${tables === undefined ? "no table" : "with a lookup table, no mint in it"}, ${landed.computeUnitsConsumed ?? "?"} CU): the dealer's proof verified with the member paying, vault +${DELIVER} tSPYx, dealer +${paid} lamports, privately. A2 refused; A1 leaves no dealer signature to reuse.`, extra);
  ev.finish("FAIL", "See verdict: which check failed says what to fix.", extra);
} catch (e) { ev.finish("BLOCKED", `Stopped: ${errText(e)}`); }
