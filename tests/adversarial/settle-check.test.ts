// A11: the member's browser refuses any settlement that isn't exactly "this proposal's
// execute plus the dealer's Rings delivery, the member paying only the fee". Built in the
// shape T9b landed: v0, member pays, compute limit, Squads execute, Rings delivery, one table.
import { describe, expect, it } from "vitest";
import * as multisig from "@sqds/multisig";
import {
  AddressLookupTableAccount,
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { composeSettlement, notYetCreated, perBuyAccounts, tableContents } from "@/lib/dealer/settle";
import { checkSettlementTransaction, sameMessage, type SettlementExpectation } from "@/lib/dealer/settleCheck";
import { RINGS_SHIELDED_POOL } from "@/lib/squads/inspect";

const seeded = (n: number) => Keypair.fromSeed(Uint8Array.from({ length: 32 }, () => n));
const member = seeded(1);
const dealer = seeded(2);
const stranger = seeded(3);
const multisigPda = seeded(4).publicKey;
const [vault] = multisig.getVaultPda({ multisigPda, index: 0 });
const pool = seeded(5).publicKey;
const dealerRecord = seeded(6).publicKey;
const vaultRecord = seeded(7).publicKey;
const MINT = "DHtPJRHBmhujzbtaE623hamHHHQAGTvR4zj6761gPX1a";
const RINGS = new PublicKey(RINGS_SHIELDED_POOL);
const INDEX = 4n;
const BLOCKHASH = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";

function executeIx(index: bigint, executor: PublicKey): TransactionInstruction {
  const [proposal] = multisig.getProposalPda({ multisigPda, transactionIndex: index });
  const [transaction] = multisig.getTransactionPda({ multisigPda, index });
  return multisig.generated.createVaultTransactionExecuteInstruction({
    multisig: multisigPda,
    proposal,
    transaction,
    member: executor,
    anchorRemainingAccounts: [
      { pubkey: vault, isSigner: false, isWritable: true },
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: dealerRecord, isSigner: false, isWritable: false },
      { pubkey: RINGS, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
  });
}

/** Same account pattern as T9b's landed delivery; 613 B of data (838 base58 characters on chain). */
function deliveryIx(extra: PublicKey[] = [], dataBytes = 613): TransactionInstruction {
  return new TransactionInstruction({
    programId: RINGS,
    keys: [
      { pubkey: dealer.publicKey, isSigner: true, isWritable: true },
      { pubkey: pool, isSigner: false, isWritable: true },
      { pubkey: RINGS, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: vaultRecord, isSigner: false, isWritable: false },
      ...extra.map((pubkey) => ({ pubkey, isSigner: false, isWritable: true })),
    ],
    data: Buffer.alloc(dataBytes, 7),
  });
}

function tableFor(addresses: string[]): AddressLookupTableAccount {
  return new AddressLookupTableAccount({
    key: seeded(9).publicKey,
    state: { deactivationSlot: BigInt("18446744073709551615"), lastExtendedSlot: 1, lastExtendedSlotStartIndex: 0, authority: dealer.publicKey, addresses: addresses.map((a) => new PublicKey(a)) },
  });
}

const want: SettlementExpectation = { member: member.publicKey.toBase58(), dealer: dealer.publicKey.toBase58(), multisig: multisigPda.toBase58(), transactionIndex: INDEX, neverInTable: [MINT] };

function honestTable(): AddressLookupTableAccount {
  return tableFor(tableContents([executeIx(INDEX, member.publicKey), deliveryIx()], [...perBuyAccounts(multisigPda, INDEX), MINT]));
}

/** Compiles any instruction list in the settlement's shape and has the dealer sign it. */
function signedBy(instructions: TransactionInstruction[], payer = member.publicKey, table = honestTable()): VersionedTransaction {
  const message = new TransactionMessage({ payerKey: payer, recentBlockhash: BLOCKHASH, instructions }).compileToV0Message([table]);
  const tx = new VersionedTransaction(message);
  tx.sign([dealer]);
  return tx;
}

function honest(): { tx: VersionedTransaction; table: AddressLookupTableAccount } {
  const table = honestTable();
  const composed = composeSettlement({ member: member.publicKey, blockhash: BLOCKHASH, execute: executeIx(INDEX, member.publicKey), delivery: [deliveryIx()], table });
  if (!composed.ok) throw new Error(composed.detail);
  composed.value.sign([dealer]);
  return { tx: composed.value, table };
}

const limit = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });

describe("the club's lookup table", () => {
  it("holds the club's fixed accounts and never a mint, a signer, a called program or a per-buy PDA", () => {
    const contents = tableContents([executeIx(INDEX, member.publicKey), deliveryIx([new PublicKey(MINT)])], [...perBuyAccounts(multisigPda, INDEX), MINT]);
    expect(contents).toEqual([multisigPda, vault, pool, dealerRecord, vaultRecord, SystemProgram.programId].map((k) => k.toBase58()).sort());
  });
  it("asks for the same table on every buy of the club", () => {
    const later = tableContents([executeIx(9n, member.publicKey), deliveryIx()], [...perBuyAccounts(multisigPda, 9n), MINT]);
    expect(later).toEqual(honestTable().state.addresses.map((a) => a.toBase58()));
  });
  it("leaves out the record accounts each buy creates, so the next buy finds the same table (live run 3)", () => {
    // Rings creates a new record account per private leg, at a new address every buy.
    const forBuy = (index: bigint, records: PublicKey[]) => {
      const ixs = [executeIx(index, member.publicKey), deliveryIx(records)];
      const perBuy = [...perBuyAccounts(multisigPda, index), MINT];
      const candidates = tableContents(ixs, perBuy);
      const infos = candidates.map((a) => (records.some((r) => r.toBase58() === a) ? null : {}));
      return tableContents(ixs, [...perBuy, ...notYetCreated(candidates, infos)]);
    };
    const first = forBuy(INDEX, [seeded(20).publicKey, seeded(21).publicKey]);
    const second = forBuy(9n, [seeded(22).publicKey, seeded(23).publicKey]);
    expect(second).toEqual(first);
    expect(first).not.toContain(seeded(20).publicKey.toBase58());
  });
  it("refuses an account read that doesn't line up with the addresses", () => {
    expect(() => notYetCreated(["a", "b"], [null])).toThrow();
  });
});

describe("composing the settlement", () => {
  it("fits one v0 transaction at T9b's delivery size (613 B of data), with the member as fee payer", () => {
    const { tx } = honest();
    expect(tx.serialize().length).toBeLessThanOrEqual(1_232);
    expect(tx.message.staticAccountKeys[0]?.equals(member.publicKey)).toBe(true);
  });
  it("refuses a settlement that doesn't fit", () => {
    const r = composeSettlement({ member: member.publicKey, blockhash: BLOCKHASH, execute: executeIx(INDEX, member.publicKey), delivery: [deliveryIx([], 900)], table: honestTable() });
    expect(r).toMatchObject({ ok: false, code: "SETTLEMENT_WOULD_FAIL" });
  });
});

describe("A11 the member's browser checks the dealer's settlement before signing", () => {
  it("A11: accepts the honest settlement and hands back the delivery with resolved accounts", async () => {
    const { tx, table } = honest();
    const r = await checkSettlementTransaction(tx, [table], want);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.delivery.accounts).toContain(vaultRecord.toBase58());
  });

  const refusals: [string, () => { tx: VersionedTransaction; table?: AddressLookupTableAccount }][] = [
    ["another proposal's execute", () => ({ tx: signedBy([limit, executeIx(5n, member.publicKey), deliveryIx()]) })],
    ["an execute by someone else", () => ({ tx: signedBy([limit, executeIx(INDEX, stranger.publicKey), deliveryIx()]) })],
    ["an extra transfer out of the member's wallet", () => ({ tx: signedBy([limit, executeIx(INDEX, member.publicKey), deliveryIx(), SystemProgram.transfer({ fromPubkey: member.publicKey, toPubkey: dealer.publicKey, lamports: 1 })]) })],
    ["a priority-fee instruction that would raise the member's fee", () => ({ tx: signedBy([limit, ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000_000 }), executeIx(INDEX, member.publicKey), deliveryIx()]) })],
    ["no compute limit first", () => ({ tx: signedBy([executeIx(INDEX, member.publicKey), deliveryIx()]) })],
    ["the member's wallet inside the delivery", () => ({ tx: signedBy([limit, executeIx(INDEX, member.publicKey), deliveryIx([member.publicKey])]) })],
    ["the dealer paying the fee instead (another shape)", () => ({ tx: signedBy([limit, executeIx(INDEX, member.publicKey), deliveryIx()], dealer.publicKey) })],
    ["a lookup table that holds a mint", () => {
      const table = tableFor([...honestTable().state.addresses.map((a) => a.toBase58()), MINT]);
      return { tx: signedBy([limit, executeIx(INDEX, member.publicKey), deliveryIx()], member.publicKey, table), table };
    }],
  ];
  it.each(refusals)("A11: refuses %s", async (_name, make) => {
    const { tx, table } = make();
    const r = await checkSettlementTransaction(tx, [table ?? honestTable()], want);
    expect(r).toMatchObject({ ok: false, code: "SETTLEMENT_TX_MISMATCH" });
  });

  it("A11: refuses a dealer signature that doesn't verify", async () => {
    const { tx, table } = honest();
    const forged = Uint8Array.from(tx.signatures[1] ?? []);
    forged[0] = (forged[0] ?? 0) ^ 1;
    tx.signatures[1] = forged;
    expect(await checkSettlementTransaction(tx, [table], want)).toMatchObject({ ok: false, code: "SETTLEMENT_TX_MISMATCH" });
  });

  it("A11: refuses a settlement the dealer hasn't signed", async () => {
    const table = honestTable();
    const composed = composeSettlement({ member: member.publicKey, blockhash: BLOCKHASH, execute: executeIx(INDEX, member.publicKey), delivery: [deliveryIx()], table });
    if (!composed.ok) throw new Error(composed.detail);
    expect(await checkSettlementTransaction(composed.value, [table], want)).toMatchObject({ ok: false, code: "SETTLEMENT_TX_MISMATCH" });
  });

  it("A11: refuses when the lookup table it uses wasn't provided", async () => {
    const { tx } = honest();
    expect(await checkSettlementTransaction(tx, [], want)).toMatchObject({ ok: false, code: "SETTLEMENT_TX_MISMATCH" });
  });

  it("A11: refuses a legacy transaction", async () => {
    const legacy = new Transaction({ feePayer: member.publicKey, recentBlockhash: BLOCKHASH }).add(limit, executeIx(INDEX, member.publicKey), deliveryIx([], 200));
    const asVersioned = VersionedTransaction.deserialize(legacy.serialize({ requireAllSignatures: false, verifySignatures: false }));
    expect(await checkSettlementTransaction(asVersioned, [], want)).toMatchObject({ ok: false, code: "SETTLEMENT_TX_MISMATCH" });
  });
});

describe("A10 a wallet that edits the message", () => {
  it("is caught byte for byte, and an edit voids the dealer's signature", async () => {
    const { tx, table } = honest();
    const edited = signedBy([ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }), executeIx(INDEX, member.publicKey), deliveryIx()]);
    edited.signatures[1] = Uint8Array.from(tx.signatures[1] ?? []);
    expect(sameMessage(tx, edited)).toBe(false);
    expect(sameMessage(tx, VersionedTransaction.deserialize(tx.serialize()))).toBe(true);
    expect(await checkSettlementTransaction(edited, [table], want)).toMatchObject({ ok: false, code: "SETTLEMENT_TX_MISMATCH" });
  });
});
