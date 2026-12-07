// The decoder must read back exactly what the SDK's own encoder writes (T7 relied on it).
import { describe, expect, it } from "vitest";
import { encodeTransactInstructionData, type TransactInstructionData } from "@heliuslabs/spr/interface";
import { DecodeError, TRANSACT_TAG, decodeTransact } from "./transactDecode";

type Fixed<N extends number> = Uint8Array & { readonly __fixedBytesLength: N };
const filled = <N extends number>(n: N, seed: number): Fixed<N> => Uint8Array.from({ length: n }, (_, i) => (seed + i * 7) & 0xff) as Fixed<N>;

const U64_MAX = (1n << 64n) - 1n;

const base: TransactInstructionData = {
  expiryUnixTs: 1_800_000_123n,
  txViewingPk: filled(33, 1),
  salt: filled(16, 2),
  interfaceTransfers: [
    { kind: "solWithdrawal", amount: 5_000n },
    { kind: "splDeposit", amount: U64_MAX, splInterfaceBump: 254 },
  ],
  dataHash: filled(32, 3),
  outputs: [
    { utxoHash: filled(32, 4), ownerTag: { kind: "account", index: 3 }, data: filled(89, 5) },
    { utxoHash: filled(32, 6), ownerTag: { kind: "inline", value: filled(32, 7) }, data: filled(89, 8) },
    { utxoHash: filled(32, 9), ownerTag: { kind: "inline", value: filled(32, 10) } },
  ],
  messages: [{ viewTag: filled(32, 11), data: filled(300, 12) }],
  privateTxHash: filled(32, 13),
  circuit: { kind: "confidentialSigner", inputs: 1, outputs: 3, publicAssetSlots: 1 },
  proof: { a: filled(32, 14), b: filled(128, 15), c: filled(32, 16) },
  inputs: [
    { nullifierHash: filled(32, 17), treeIndex: 0 },
    { nullifierHash: filled(32, 18), treeIndex: 0 },
  ],
  treeContexts: [{ utxoTreeRootIndex: 513, nullifierTreeRootIndex: 7 }],
};

const eddsa: TransactInstructionData = {
  ...base,
  interfaceTransfers: [],
  dataHash: undefined,
  ringDataHash: filled(32, 19),
  messages: [],
  circuit: {
    kind: "confidentialEddsa",
    inputs: 2,
    outputs: 3,
    publicAssetSlots: 0,
    proofData: { bsb22Commitment: { commitment: filled(32, 20), commitmentPok: filled(32, 21) }, ownerPk: filled(32, 22) },
  },
};

function instructionBytes(value: TransactInstructionData): Uint8Array {
  const body = encodeTransactInstructionData(value);
  const out = new Uint8Array(body.length + 1);
  out[0] = TRANSACT_TAG;
  out.set(body, 1);
  return out;
}

function expectRoundTrip(value: TransactInstructionData, circuitTag: number): void {
  const d = decodeTransact(instructionBytes(value));
  expect(d.expiryUnixTs).toBe(value.expiryUnixTs);
  expect(d.txViewingPk).toEqual(Uint8Array.from(value.txViewingPk));
  expect(d.salt).toEqual(Uint8Array.from(value.salt));
  expect(d.interfaceTransfers.map((t) => t.amount)).toEqual(value.interfaceTransfers.map((t) => t.amount));
  expect(d.dataHash).toEqual(value.dataHash === undefined ? undefined : Uint8Array.from(value.dataHash));
  expect(d.ringDataHash).toEqual(value.ringDataHash === undefined ? undefined : Uint8Array.from(value.ringDataHash));
  expect(d.outputs).toHaveLength(value.outputs.length);
  value.outputs.forEach((o, i) => {
    const got = d.outputs[i];
    expect(got?.utxoHash).toEqual(Uint8Array.from(o.utxoHash));
    expect(got?.data).toEqual(o.data === undefined ? undefined : Uint8Array.from(o.data));
    expect(got?.ownerTag).toEqual(o.ownerTag.kind === "inline" ? { kind: "inline", value: Uint8Array.from(o.ownerTag.value) } : o.ownerTag);
  });
  expect(d.messages).toEqual(value.messages.map((m) => ({ viewTag: Uint8Array.from(m.viewTag), data: Uint8Array.from(m.data) })));
  expect(d.privateTxHash).toEqual(Uint8Array.from(value.privateTxHash));
  expect(d.circuitTag).toBe(circuitTag);
  expect(d.nullifiers).toEqual(value.inputs.map((x) => Uint8Array.from(x.nullifierHash)));
}

describe("decodeTransact reads what the SDK encoder writes", () => {
  it("round-trips a confidentialSigner transact", () => {
    expectRoundTrip(base, 0);
  });
  it("round-trips a confidentialEddsa transact (proof data skipped, not misread as outputs)", () => {
    expectRoundTrip(eddsa, 7);
  });
  it("reads the no-expiry sentinel (u64 max) exactly, as T7's real proposal carried", () => {
    expect(decodeTransact(instructionBytes({ ...base, expiryUnixTs: U64_MAX })).expiryUnixTs).toBe(U64_MAX);
  });
});

describe("decodeTransact refuses anything it can't read exactly", () => {
  const good = instructionBytes(base);
  it("refuses trailing bytes", () => {
    const padded = new Uint8Array(good.length + 1);
    padded.set(good);
    expect(() => decodeTransact(padded)).toThrow(/trailing bytes/);
  });
  it.each([0, 1, 40, good.length - 1])("refuses data truncated to %i bytes", (len) => {
    expect(() => decodeTransact(good.slice(0, len))).toThrow(DecodeError);
  });
  it("refuses a non-transact tag", () => {
    const other = good.slice();
    other[0] = TRANSACT_TAG + 1;
    expect(() => decodeTransact(other)).toThrow(/not a transact instruction/);
  });
  it("refuses an option flag that is neither 0 nor 1", () => {
    const flagAt = 1 + 8 + 33 + 16 + 1 + (1 + 8) + (1 + 8 + 1);
    const bad = good.slice();
    expect(bad[flagAt]).toBe(1);
    bad[flagAt] = 2;
    expect(() => decodeTransact(bad)).toThrow(/option flag/);
  });
});
