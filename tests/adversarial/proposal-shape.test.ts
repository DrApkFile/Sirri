// A05: the dealer only reads a payment from a proposal that runs exactly one Rings transfer.
import { describe, expect, it } from "vitest";
import { getAddressEncoder, address } from "@solana/kit";
import { initializePoseidon } from "@heliuslabs/spr";
import { X25519Keypair } from "@heliuslabs/spr/keypair";
import { onlyRingsInstruction, previewOf, type InnerMessage } from "@/lib/dealer/preview";
import { COMPUTE_BUDGET, RINGS_SHIELDED_POOL } from "@/lib/squads/inspect";
import { DecodeError, type DecodedTransact } from "@/lib/rings/transactDecode";

const SYSTEM = "11111111111111111111111111111111";
const VAULT = "7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5";
const TREE = "B23Z9QuS2YRnx8wikQT52R8XSAkUx4H56ZMxzLXwN5oW";
const KEYS = [VAULT, TREE, RINGS_SHIELDED_POOL, COMPUTE_BUDGET, SYSTEM];
const ix = (program: number, accounts: number[] = [1, 0]) => ({ programIdIndex: program, accountIndexes: accounts, data: Uint8Array.of(16) });
const msg = (instructions: InnerMessage["instructions"], addressTableLookups = 0): InnerMessage => ({ accountKeys: KEYS, instructions, addressTableLookups });

describe("A05 proposal shape", () => {
  it("accepts one Rings instruction with compute budget, and names its accounts in order", () => {
    expect(onlyRingsInstruction(msg([ix(3, []), ix(2)]))).toMatchObject({ ok: true, value: { accounts: [TREE, VAULT] } });
  });
  it("A05: refuses a proposal that also runs the system program (could move SOL out)", () => {
    expect(onlyRingsInstruction(msg([ix(2), ix(4)]))).toMatchObject({ ok: false, code: "PROPOSAL_WRONG_SHAPE" });
  });
  it("A05: refuses two Rings instructions (the dealer would read only one)", () => {
    expect(onlyRingsInstruction(msg([ix(2), ix(2)]))).toMatchObject({ ok: false, code: "PROPOSAL_WRONG_SHAPE" });
  });
  it("A05: refuses a proposal with no Rings instruction", () => {
    expect(onlyRingsInstruction(msg([ix(3, [])]))).toMatchObject({ ok: false, code: "PROPOSAL_WRONG_SHAPE" });
  });
  it("A05: refuses address lookup tables", () => {
    expect(onlyRingsInstruction(msg([ix(2)], 1))).toMatchObject({ ok: false, code: "PROPOSAL_WRONG_SHAPE" });
  });
  it("A05: refuses a program index outside the message", () => {
    expect(onlyRingsInstruction(msg([ix(2), ix(9)]))).toMatchObject({ ok: false, code: "PROPOSAL_WRONG_SHAPE" });
  });
  it("A05: refuses a Rings instruction naming an account outside the message", () => {
    expect(onlyRingsInstruction(msg([ix(2, [0, 9])]))).toMatchObject({ ok: false, code: "PROPOSAL_WRONG_SHAPE" });
  });
});

const decoded = (ownerTag: DecodedTransact["outputs"][number]["ownerTag"], txViewingPk: Uint8Array = X25519Keypair.generate().publicKey().toBytes()): DecodedTransact => ({
  expiryUnixTs: 0n,
  txViewingPk,
  salt: new Uint8Array(16),
  interfaceTransfers: [],
  dataHash: undefined,
  ringDataHash: undefined,
  outputs: [{ utxoHash: new Uint8Array(32).fill(1), ownerTag, data: undefined }],
  messages: [],
  privateTxHash: new Uint8Array(32),
  circuitTag: 0,
  nullifiers: [],
});

describe("preview of an unexecuted transfer", () => {
  it("resolves an account owner tag to the instruction's own account at that index (as T7 proved)", async () => {
    await initializePoseidon();
    const p = previewOf(decoded({ kind: "account", index: 1 }), [VAULT, TREE], 5n);
    expect(p.outputSlots[0]?.viewTag).toEqual(Uint8Array.from(getAddressEncoder().encode(address(TREE))));
    expect(p.outputSlots[0]?.payload).toEqual(new Uint8Array(0));
  });
  it("refuses an owner tag that points past the instruction's accounts instead of guessing", async () => {
    await initializePoseidon();
    expect(() => previewOf(decoded({ kind: "account", index: 2 }), [VAULT, TREE], 5n)).toThrow(DecodeError);
  });
  it("reports a malformed transaction viewing key as undecodable, so the dealer answers PAYMENT_UNVERIFIABLE", async () => {
    await initializePoseidon();
    expect(() => previewOf(decoded({ kind: "inline", value: new Uint8Array(32) }, new Uint8Array(33).fill(0xff)), [VAULT], 5n)).toThrow(DecodeError);
  });
});
