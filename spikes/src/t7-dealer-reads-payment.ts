// T7: Can the dealer read what it will be paid from an APPROVED but NOT YET EXECUTED
// Squads proposal, before it delivers anything?
//
//  1. Club (T1's vault) builds a private SOL transfer to the dealer and wraps it in a
//     Squads proposal. Both members approve. Execution is HELD.
//  2. Dealer reads the vault transaction account, finds the Rings `transact`
//     instruction, decodes it (our decoder; the SDK ships no decoder), and builds an
//     indexed-transaction preview from it.
//  3. Dealer runs the SDK's own decryptTransactions on a throwaway COPY of its wallet,
//     fed only that preview. PASS 1: it sees exactly the amount the club is sending.
//  4. Tamper checks: a flipped ciphertext byte, and a flipped commitment byte, must each
//     make the dealer see 0 (the SDK checks the decrypted note against the commitment).
//  5. Execute. Fetch the indexer's own record of the same transaction. PASS 2: our
//     preview matches it field by field (tags, commitments, payloads, nullifiers).
//  6. PASS 3: the dealer's real synced balance rose by exactly what the preview showed.
//
// Spends a little of the vault's private SOL (default 0.001). Run T1/T4 first if empty.
import { Connection, PublicKey } from "@solana/web3.js";
import * as multisig from "@sqds/multisig";
import { address, getAddressEncoder, type Address, type Signature } from "@solana/kit";
import { SOL_MINT, Wallet, syncWallet, initializePoseidon } from "@heliuslabs/spr";
import { LocalKeys, atSlot } from "@heliuslabs/spr/client";
import { ProgramOwner, ShieldedPda } from "@heliuslabs/spr/program";
import { ShieldedKeypair, SigningKey, X25519PublicKey, bytes32 } from "@heliuslabs/spr/keypair";
import { buildTransferTransaction } from "@heliuslabs/spr/wallet";
import { decryptTransactions, deserializeWallet, serializeWallet } from "@heliuslabs/spr/transaction";
import { existsSync } from "node:fs";
import { env, rpcUrl, ringsClient, loadSecret, actor, memberActor, instructionsOf, explorer,
  Evidence, loadState, errText, PATIENT_POLL } from "./common.js";
import { runAsVault } from "./squads.js";
import { decodeTransact, type DecodedTransact } from "./transact-decode.js";

const NET = "devnet" as const;
const SHIELDED_POOL = "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW";
const PAY_LAMPORTS = BigInt(process.env.T7_PAY_LAMPORTS || "1000000");
const PLACEHOLDER_TREE = "11111111111111111111111111111111" as Address; // unknown before execution; storage metadata only

const ev = new Evidence("t7-dealer-reads-payment", "Can the dealer read its incoming amount from an approved, unexecuted club proposal before delivering?");
const state = loadState();
if (!state.multisig || !state.vault || !state.clubViewingSeedHex) ev.finish("BLOCKED", "Run T1 first (needs its club, vault and viewing key).");
if (!existsSync("evidence/dealer-keypair.json")) ev.finish("BLOCKED", "Run T6 first (needs the registered dealer).");

function balanceOf(wallet: Wallet, mint: Address): bigint {
  try { return wallet.balance(mint).amount; }
  catch (e) { if ((e as { code?: string }).code === "TRANSACTION_UNKNOWN_MINT") return 0n; throw e; }
}
const hex = (b: Uint8Array | undefined) => (b === undefined ? "∅" : Buffer.from(b).toString("hex"));
const addrBytes = (a: string) => Uint8Array.from(getAddressEncoder().encode(address(a)));

/** The decoded instruction, shaped like the SDK's IndexedShieldedTransaction (decrypt side). */
function previewOf(d: DecodedTransact, ixAccounts: readonly string[], slot: bigint) {
  return {
    slot,
    txSignature: "1111111111111111111111111111111111111111111111111111111111111111" as Signature, // not on chain yet
    txViewingPublicKey: X25519PublicKey.fromBytes(d.txViewingPk),
    salt: d.salt,
    outputSlots: d.outputs.map((o) => ({
      viewTag: o.ownerTag.kind === "inline" ? o.ownerTag.value : addrBytes(ixAccounts[o.ownerTag.index] ?? PLACEHOLDER_TREE),
      outputContext: { hash: o.utxoHash, tree: PLACEHOLDER_TREE, leafIndex: 0n },
      payload: o.data ?? new Uint8Array(0),
    })),
    messages: d.messages,
    nullifiers: d.nullifiers,
    proofless: false,
  };
}
type Preview = ReturnType<typeof previewOf>;

async function amountSeen(base: Wallet, keys: LocalKeys, preview: Preview): Promise<{ seen: bigint; report: unknown }> {
  const copy = deserializeWallet(serializeWallet(base)); // never touch the real wallet
  const before = balanceOf(copy, SOL_MINT);
  const report = await decryptTransactions({ wallet: copy, keys: keys as never, transactions: [preview as never] });
  return { seen: balanceOf(copy, SOL_MINT) - before, report };
}

/** Tampered input may make the SDK throw instead of skipping: both mean "the dealer can't see a payment". */
async function seenOrRefused(base: Wallet, keys: LocalKeys, preview: Preview): Promise<bigint | string> {
  try { return (await amountSeen(base, keys, preview)).seen; }
  catch (e) { return `refused: ${(e as { code?: string }).code ?? errText(e)}`; }
}
const shownNothing = (v: bigint | string) => v === 0n || typeof v === "string";

function flip(b: Uint8Array, at: number): Uint8Array {
  const c = b.slice();
  if (c.length > 0) c[Math.min(at, c.length - 1)]! ^= 0x01;
  return c;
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

  const dealerShielded = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(dealer.seed.slice())));
  const dealerKeys = LocalKeys.fromKeypair(dealerShielded, client.proofService);
  const dealerWallet = new Wallet({ identity: dealerShielded.shieldedAddress() });
  await syncWallet({ client, wallet: dealerWallet, keys: dealerKeys, config: { retry: PATIENT_POLL } });
  const dealerBefore = balanceOf(dealerWallet, SOL_MINT);

  const clubViewing = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(bytes32(Uint8Array.from(Buffer.from(state.clubViewingSeedHex!, "hex")))));
  const vaultShielded = ShieldedPda.withViewingKey(vaultAddr, ProgramOwner.nullifierKey(), clubViewing.viewingKey().clone()).shieldedAddress();
  const vaultKeys = LocalKeys.fromKeys({ address: vaultShielded, viewingKeys: [clubViewing.viewingKey().clone()], nullifierKey: ProgramOwner.nullifierKey() }, client.proofService);
  const vaultWallet = new Wallet({ identity: vaultShielded });
  await syncWallet({ client, wallet: vaultWallet, keys: vaultKeys, config: { retry: PATIENT_POLL } });
  const vaultSol = balanceOf(vaultWallet, SOL_MINT);
  ev.step("before", { dealerPrivateLamports: dealerBefore, vaultPrivateLamports: vaultSol, paying: PAY_LAMPORTS });
  if (vaultSol < PAY_LAMPORTS) ev.finish("BLOCKED", `Vault has ${vaultSol} private lamports, needs ${PAY_LAMPORTS}. Top it up with T4 (Gloam pays vault) or T1.`);

  const pay = await buildTransferTransaction({ client, wallet: vaultWallet, keys: vaultKeys, feePayer: vaultAddr, recipient: dealer.signer.address, amount: PAY_LAMPORTS });

  const checks: Record<string, unknown> = {};
  let preview: Preview | undefined;

  const run = await runAsVault(connection, multisigPda, vaultPda, instructionsOf(pay), [payer.web3, member.web3], Date.now(), 0, async (index) => {
    // ---- the dealer's view: approved proposal, nothing executed ----
    const [proposalPda] = multisig.getProposalPda({ multisigPda, transactionIndex: index });
    const proposal = await multisig.accounts.Proposal.fromAccountAddress(connection, proposalPda);
    checks.proposalStatus = proposal.status.__kind;
    const [txPda] = multisig.getTransactionPda({ multisigPda, index });
    const vtx = await multisig.accounts.VaultTransaction.fromAccountAddress(connection, txPda);
    if (vtx.message.addressTableLookups.length > 0) throw new Error("proposal uses address lookup tables; resolve them first (not needed in T7 so far)");
    const keys = vtx.message.accountKeys.map((k) => k.toBase58());
    const programs = vtx.message.instructions.map((ix) => keys[ix.programIdIndex]);
    checks.innerPrograms = programs;
    const ringsIxs = vtx.message.instructions.filter((ix) => keys[ix.programIdIndex] === SHIELDED_POOL);
    if (ringsIxs.length !== 1) throw new Error(`expected exactly 1 Rings instruction, found ${ringsIxs.length}`);
    const ix = ringsIxs[0]!;
    const ixAccounts = Array.from(ix.accountIndexes, (i) => keys[i]!);
    const decoded = decodeTransact(Uint8Array.from(ix.data));
    checks.decoded = {
      circuitTag: decoded.circuitTag, outputs: decoded.outputs.length,
      ownerTags: decoded.outputs.map((o) => (o.ownerTag.kind === "inline" ? "inline" : `account#${o.ownerTag.index}=${ixAccounts[o.ownerTag.index]}`)),
      payloadBytes: decoded.outputs.map((o) => o.data?.length ?? 0), messages: decoded.messages.length,
      nullifiers: decoded.nullifiers.length, interfaceTransfers: decoded.interfaceTransfers.map((t) => ({ kind: t.kind, amount: t.amount })),
      expiryUnixTs: decoded.expiryUnixTs, secondsToExpiry: Number(decoded.expiryUnixTs) - Math.floor(Date.now() / 1000),
    };
    preview = previewOf(decoded, ixAccounts, BigInt(await connection.getSlot("confirmed")));

    const honest = await amountSeen(dealerWallet, dealerKeys, preview);
    checks.previewSeen = honest.seen;
    checks.previewReport = honest.report;
    ev.step("dealer read the approved, unexecuted proposal", { proposalStatus: checks.proposalStatus, seenLamports: honest.seen, expected: PAY_LAMPORTS });

    // Tamper each payload-bearing slot on its own. Run 1 flipped only the FIRST such slot and still
    // saw the full amount, so that slot was not the dealer's. Now: find which slot carries the
    // dealer's note, and check that corrupting THAT slot (or every slot) hides the payment.
    const p0 = preview;
    const perSlot: Record<string, string> = {};
    for (const [i, slot] of p0.outputSlots.entries()) {
      if (slot.payload.length === 0) continue;
      for (const at of [0, Math.floor(slot.payload.length / 2), slot.payload.length - 1]) {
        const t = { ...p0, outputSlots: p0.outputSlots.map((s, j) => (j === i ? { ...s, payload: flip(s.payload, at) } : s)) };
        perSlot[`slot${i}@${at}`] = String(await seenOrRefused(dealerWallet, dealerKeys, t));
      }
    }
    checks.tamperPerSlot = perSlot;
    const dealerSlots = Object.entries(perSlot).filter(([, v]) => v !== String(PAY_LAMPORTS)).map(([k]) => k.split("@")[0]);
    checks.dealerSlots = [...new Set(dealerSlots)];
    const allFlipped = { ...p0, outputSlots: p0.outputSlots.map((s) => ({ ...s, payload: flip(s.payload, Math.floor(s.payload.length / 2)) })) };
    const tamperedHash = { ...p0, outputSlots: p0.outputSlots.map((s) => ({ ...s, outputContext: { ...s.outputContext, hash: flip(s.outputContext.hash, 31) } })) };
    checks.tamperedCipherSeen = await seenOrRefused(dealerWallet, dealerKeys, allFlipped);
    checks.tamperedHashSeen = await seenOrRefused(dealerWallet, dealerKeys, tamperedHash);
    ev.step("tamper checks (all-slots and commitment should be 0)", {
      perSlot, dealerSlots: checks.dealerSlots, everySlotFlipped: checks.tamperedCipherSeen, flippedCommitment: checks.tamperedHashSeen,
    });
  });
  ev.step("club executed the payment", { execute: explorer(run.executeSig, NET) });

  // ---- after execution: compare with the indexer's own record ----
  const slot = await client.confirmTransaction(run.executeSig as never);
  // Waits until the indexer has the execution; a timeout here is recorded, and the lookup below decides.
  try { await client.confirmPrivateTransaction(run.executeSig as never, atSlot(slot, PATIENT_POLL)); }
  catch (e) { ev.step("indexer slow to show the execution", { error: errText(e) }); }
  const indexed = await client.getShieldedTransactionsBySignature(run.executeSig as never, atSlot(slot, PATIENT_POLL));
  const real = indexed.transactions[0]?.transaction;
  const diffs: string[] = [];
  if (real === undefined || preview === undefined) diffs.push("indexer has no record of the execution");
  else {
    if (hex(real.salt) !== hex(preview.salt)) diffs.push("salt");
    if (hex(real.txViewingPublicKey?.toBytes?.() as Uint8Array | undefined) !== hex(preview.txViewingPublicKey.toBytes?.() as Uint8Array | undefined)) diffs.push("txViewingPublicKey");
    if (real.nullifiers.map(hex).join() !== preview.nullifiers.map(hex).join()) diffs.push("nullifiers");
    if (real.outputSlots.length !== preview.outputSlots.length) diffs.push(`outputSlots.length ${real.outputSlots.length} vs ${preview.outputSlots.length}`);
    real.outputSlots.forEach((s, i) => {
      const p = preview!.outputSlots[i];
      if (p === undefined) return;
      if (hex(s.viewTag) !== hex(p.viewTag)) diffs.push(`slot${i}.viewTag`);
      if (hex(s.outputContext.hash) !== hex(p.outputContext.hash)) diffs.push(`slot${i}.hash`);
      if (hex(s.payload) !== hex(p.payload)) diffs.push(`slot${i}.payload`);
    });
    if (real.messages.length !== preview.messages.length) diffs.push("messages.length");
    checks.indexedSeen = (await amountSeen(dealerWallet, dealerKeys, real as never)).seen; // the SDK's normal path, for comparison
  }
  checks.diffs = diffs;
  ev.step("preview vs indexer record", { diffs, indexedSeenWithCopy: checks.indexedSeen });

  await syncWallet({ client, wallet: dealerWallet, keys: dealerKeys, config: { requireSlot: slot, retry: PATIENT_POLL } });
  const delta = balanceOf(dealerWallet, SOL_MINT) - dealerBefore;
  ev.step("dealer's real balance change", { delta });

  const pass1 = checks.previewSeen === PAY_LAMPORTS;
  // A dealer slot must exist (corrupting it changes what the dealer sees), and corrupting every
  // slot or the commitment must show 0. Slots that aren't the dealer's are allowed to be ignored.
  const pass1b = (checks.dealerSlots as string[]).length > 0 && shownNothing(checks.tamperedCipherSeen as bigint | string) && shownNothing(checks.tamperedHashSeen as bigint | string);
  const pass2 = diffs.length === 0;
  const pass3 = delta === checks.previewSeen;
  const verdict = { readBeforeExecute: pass1, tamperRefused: pass1b, matchesIndexer: pass2, matchesRealBalance: pass3 };
  if (pass1 && pass1b && pass2 && pass3) ev.finish("PASS", `Dealer read ${PAY_LAMPORTS} lamports from the approved, unexecuted proposal; tampering showed 0; preview matched the indexer; real balance rose by the same amount.`, { verdict, checks });
  ev.finish("FAIL", "See verdict and checks: which part failed tells us what to fix.", { verdict, checks });
} catch (e) { ev.finish("BLOCKED", `Stopped: ${errText(e)}`); }
