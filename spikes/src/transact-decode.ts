// Reads a Rings `transact` instruction (shielded pool, tag 16) back into its parts.
// @heliuslabs/spr 0.9.0-alpha only ships the ENCODER (interface/codecs writeTransactData);
// this mirrors it field by field. Every read is bounds-checked and the whole buffer must
// be consumed, so a layout change upstream fails loudly instead of decoding garbage.

export const TRANSACT_TAG = 16;

export interface DecodedOutput {
  readonly utxoHash: Uint8Array; // 32
  readonly ownerTag: { readonly kind: "inline"; readonly value: Uint8Array } | { readonly kind: "account"; readonly index: number };
  readonly data: Uint8Array | undefined;
}

export interface DecodedTransact {
  readonly expiryUnixTs: bigint;
  readonly txViewingPk: Uint8Array; // 33
  readonly salt: Uint8Array; // 16
  readonly interfaceTransfers: readonly { kind: number; amount: bigint }[];
  readonly dataHash: Uint8Array | undefined;
  readonly ringDataHash: Uint8Array | undefined;
  readonly outputs: readonly DecodedOutput[];
  readonly messages: readonly { viewTag: Uint8Array; data: Uint8Array }[];
  readonly privateTxHash: Uint8Array;
  readonly circuitTag: number;
  readonly nullifiers: readonly Uint8Array[];
}

export class DecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecodeError";
  }
}

class Reader {
  #o = 0;
  constructor(private readonly b: Uint8Array) {}
  get offset(): number { return this.#o; }
  bytes(n: number, name: string): Uint8Array {
    if (this.#o + n > this.b.length) throw new DecodeError(`${name}: needs ${n} bytes at ${this.#o}, only ${this.b.length - this.#o} left`);
    const out = this.b.slice(this.#o, this.#o + n);
    this.#o += n;
    return out;
  }
  u8(name: string): number { return this.bytes(1, name)[0]!; }
  u16(name: string): number { const b = this.bytes(2, name); return b[0]! | (b[1]! << 8); }
  u64(name: string): bigint {
    const b = this.bytes(8, name);
    let v = 0n;
    for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[i]!);
    return v;
  }
  bool(name: string): boolean {
    const v = this.u8(name);
    if (v !== 0 && v !== 1) throw new DecodeError(`${name}: option flag ${v} is not 0/1`);
    return v === 1;
  }
  end(): void {
    if (this.#o !== this.b.length) throw new DecodeError(`${this.b.length - this.#o} trailing bytes: layout differs from 0.9.0-alpha`);
  }
}

// Circuit tags from writeCircuit (interface/codecs/index.js).
const EDDSA = new Set([7, 8]); // confidentialEddsa(+Cached): bsb22 (64) + ownerPk (32)
const ANON_RING = new Set([3, 6]); // anonymousRingEddsa(+Cached): bsb22 (64) + flag (1) + tag (32)
const CACHED = new Set([4, 5, 6, 8]); // carry a cacheAccess whose length we can't read from the bytes

export function decodeTransact(data: Uint8Array): DecodedTransact {
  const r = new Reader(data);
  const tag = r.u8("instructionTag");
  if (tag !== TRANSACT_TAG) throw new DecodeError(`not a transact instruction (tag ${tag})`);
  const expiryUnixTs = r.u64("expiryUnixTs");
  const txViewingPk = r.bytes(33, "txViewingPk");
  const salt = r.bytes(16, "salt");
  const interfaceTransfers: { kind: number; amount: bigint }[] = [];
  for (let i = 0, n = r.u8("interfaceTransfers.length"); i < n; i++) {
    const kind = r.u8("interfaceTransfer.kind");
    const amount = r.u64("interfaceTransfer.amount");
    if (kind === 2 || kind === 3) r.u8("interfaceTransfer.splInterfaceBump");
    else if (kind !== 0 && kind !== 1) throw new DecodeError(`interfaceTransfer.kind ${kind}`);
    interfaceTransfers.push({ kind, amount });
  }
  const dataHash = r.bool("dataHash") ? r.bytes(32, "dataHash") : undefined;
  const ringDataHash = r.bool("ringDataHash") ? r.bytes(32, "ringDataHash") : undefined;
  const outputs: DecodedOutput[] = [];
  for (let i = 0, n = r.u8("outputs.length"); i < n; i++) {
    const utxoHash = r.bytes(32, "output.utxoHash");
    const kind = r.u8("ownerTag.kind");
    const ownerTag =
      kind === 0 ? { kind: "inline" as const, value: r.bytes(32, "ownerTag.value") }
      : kind === 1 ? { kind: "account" as const, index: r.u8("ownerTag.index") }
      : (() => { throw new DecodeError(`ownerTag.kind ${kind}`); })();
    const out = r.bool("output.data") ? r.bytes(r.u16("output.data.length"), "output.data") : undefined;
    outputs.push({ utxoHash, ownerTag, data: out });
  }
  const messages: { viewTag: Uint8Array; data: Uint8Array }[] = [];
  for (let i = 0, n = r.u8("messages.length"); i < n; i++) {
    const viewTag = r.bytes(32, "message.viewTag");
    messages.push({ viewTag, data: r.bytes(r.u16("message.data.length"), "message.data") });
  }
  const privateTxHash = r.bytes(32, "privateTxHash");
  const circuitTag = r.u16("circuit.kind");
  if (CACHED.has(circuitTag)) throw new DecodeError(`cached circuit ${circuitTag}: cache layout not decodable from bytes alone`);
  r.u8("circuit.inputs"); r.u8("circuit.outputs"); r.u8("circuit.publicAssetSlots");
  if (EDDSA.has(circuitTag)) r.bytes(96, "circuit.eddsaProofData");
  if (ANON_RING.has(circuitTag)) r.bytes(97, "circuit.anonymousRingProofData");
  if (circuitTag > 8) throw new DecodeError(`unknown circuit ${circuitTag}`);
  r.bytes(32 + 128 + 32, "proof");
  const nullifiers: Uint8Array[] = [];
  for (let i = 0, n = r.u8("inputs.length"); i < n; i++) {
    nullifiers.push(r.bytes(32, "input.nullifierHash"));
    r.u8("input.treeIndex");
  }
  for (let i = 0, n = r.u8("treeContexts.length"); i < n; i++) r.bytes(4, "treeContext");
  r.end();
  return { expiryUnixTs, txViewingPk, salt, interfaceTransfers, dataHash, ringDataHash, outputs, messages, privateTxHash, circuitTag, nullifiers };
}
