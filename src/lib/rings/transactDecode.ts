// Reads a Rings `transact` instruction (shielded pool, tag 16) back into its parts.
// @heliuslabs/spr 0.9.0-alpha ships only the encoder (interface/codecs writeTransactData),
// so this mirrors it field by field. Port of spikes/src/transact-decode.ts (proven by T7).
// Every read is bounds-checked and the whole buffer must be consumed, so a layout change
// upstream fails loudly instead of decoding garbage.

export const TRANSACT_TAG = 16;

export type DecodedOwnerTag =
  | { readonly kind: "inline"; readonly value: Uint8Array }
  | { readonly kind: "account"; readonly index: number };

export interface DecodedOutput {
  readonly utxoHash: Uint8Array;
  readonly ownerTag: DecodedOwnerTag;
  readonly data: Uint8Array | undefined;
}

export interface DecodedMessage {
  readonly viewTag: Uint8Array;
  readonly data: Uint8Array;
}

export interface DecodedInterfaceTransfer {
  readonly kind: number;
  readonly amount: bigint;
}

export interface DecodedTransact {
  readonly expiryUnixTs: bigint;
  readonly txViewingPk: Uint8Array;
  readonly salt: Uint8Array;
  readonly interfaceTransfers: readonly DecodedInterfaceTransfer[];
  readonly dataHash: Uint8Array | undefined;
  readonly ringDataHash: Uint8Array | undefined;
  readonly outputs: readonly DecodedOutput[];
  readonly messages: readonly DecodedMessage[];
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

const BYTES = { hash: 32, txViewingPk: 33, salt: 16, eddsaProofData: 96, anonRingProofData: 97, proof: 32 + 128 + 32, treeContext: 4 } as const;

const INTERFACE_KIND = { solDeposit: 0, solWithdrawal: 1, splDeposit: 2, splWithdrawal: 3 } as const;
const EDDSA_CIRCUITS = new Set([7, 8]);
const ANON_RING_CIRCUITS = new Set([3, 6]);
const CACHED_CIRCUITS = new Set([4, 5, 6, 8]);
const HIGHEST_CIRCUIT = 8;

class Reader {
  #offset = 0;
  constructor(private readonly buf: Uint8Array) {}

  bytes(n: number, name: string): Uint8Array {
    if (this.#offset + n > this.buf.length) {
      throw new DecodeError(`${name}: needs ${n} bytes at ${this.#offset}, only ${this.buf.length - this.#offset} left`);
    }
    const out = this.buf.slice(this.#offset, this.#offset + n);
    this.#offset += n;
    return out;
  }

  u8(name: string): number {
    return this.bytes(1, name)[0] ?? 0;
  }

  u16(name: string): number {
    const b = this.bytes(2, name);
    return (b[0] ?? 0) | ((b[1] ?? 0) << 8);
  }

  u64(name: string): bigint {
    const b = this.bytes(8, name);
    let v = 0n;
    for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(b[i] ?? 0);
    return v;
  }

  flag(name: string): boolean {
    const v = this.u8(name);
    if (v !== 0 && v !== 1) throw new DecodeError(`${name}: option flag ${v} is not 0/1`);
    return v === 1;
  }

  end(): void {
    if (this.#offset !== this.buf.length) {
      throw new DecodeError(`${this.buf.length - this.#offset} trailing bytes: layout differs from 0.9.0-alpha`);
    }
  }
}

function readInterfaceTransfer(r: Reader): DecodedInterfaceTransfer {
  const kind = r.u8("interfaceTransfer.kind");
  const amount = r.u64("interfaceTransfer.amount");
  if (kind === INTERFACE_KIND.splDeposit || kind === INTERFACE_KIND.splWithdrawal) r.u8("interfaceTransfer.splInterfaceBump");
  else if (kind !== INTERFACE_KIND.solDeposit && kind !== INTERFACE_KIND.solWithdrawal) throw new DecodeError(`interfaceTransfer.kind ${kind}`);
  return { kind, amount };
}

function readOwnerTag(r: Reader): DecodedOwnerTag {
  const kind = r.u8("ownerTag.kind");
  if (kind === 0) return { kind: "inline", value: r.bytes(BYTES.hash, "ownerTag.value") };
  if (kind === 1) return { kind: "account", index: r.u8("ownerTag.index") };
  throw new DecodeError(`ownerTag.kind ${kind}`);
}

function readOutput(r: Reader): DecodedOutput {
  const utxoHash = r.bytes(BYTES.hash, "output.utxoHash");
  const ownerTag = readOwnerTag(r);
  const data = r.flag("output.data") ? r.bytes(r.u16("output.data.length"), "output.data") : undefined;
  return { utxoHash, ownerTag, data };
}

function readMessage(r: Reader): DecodedMessage {
  const viewTag = r.bytes(BYTES.hash, "message.viewTag");
  return { viewTag, data: r.bytes(r.u16("message.data.length"), "message.data") };
}

function readCircuit(r: Reader): number {
  const circuitTag = r.u16("circuit.kind");
  if (circuitTag > HIGHEST_CIRCUIT) throw new DecodeError(`unknown circuit ${circuitTag}`);
  if (CACHED_CIRCUITS.has(circuitTag)) throw new DecodeError(`cached circuit ${circuitTag}: cache layout not decodable from bytes alone`);
  r.u8("circuit.inputs");
  r.u8("circuit.outputs");
  r.u8("circuit.publicAssetSlots");
  if (EDDSA_CIRCUITS.has(circuitTag)) r.bytes(BYTES.eddsaProofData, "circuit.eddsaProofData");
  if (ANON_RING_CIRCUITS.has(circuitTag)) r.bytes(BYTES.anonRingProofData, "circuit.anonymousRingProofData");
  return circuitTag;
}

function repeat<T>(r: Reader, name: string, read: () => T): T[] {
  return Array.from({ length: r.u8(name) }, read);
}

export function decodeTransact(data: Uint8Array): DecodedTransact {
  const r = new Reader(data);
  const tag = r.u8("instructionTag");
  if (tag !== TRANSACT_TAG) throw new DecodeError(`not a transact instruction (tag ${tag})`);
  const expiryUnixTs = r.u64("expiryUnixTs");
  const txViewingPk = r.bytes(BYTES.txViewingPk, "txViewingPk");
  const salt = r.bytes(BYTES.salt, "salt");
  const interfaceTransfers = repeat(r, "interfaceTransfers.length", () => readInterfaceTransfer(r));
  const dataHash = r.flag("dataHash") ? r.bytes(BYTES.hash, "dataHash") : undefined;
  const ringDataHash = r.flag("ringDataHash") ? r.bytes(BYTES.hash, "ringDataHash") : undefined;
  const outputs = repeat(r, "outputs.length", () => readOutput(r));
  const messages = repeat(r, "messages.length", () => readMessage(r));
  const privateTxHash = r.bytes(BYTES.hash, "privateTxHash");
  const circuitTag = readCircuit(r);
  r.bytes(BYTES.proof, "proof");
  const nullifiers = repeat(r, "inputs.length", () => {
    const nullifier = r.bytes(BYTES.hash, "input.nullifierHash");
    r.u8("input.treeIndex");
    return nullifier;
  });
  repeat(r, "treeContexts.length", () => r.bytes(BYTES.treeContext, "treeContext"));
  r.end();
  return { expiryUnixTs, txViewingPk, salt, interfaceTransfers, dataHash, ringDataHash, outputs, messages, privateTxHash, circuitTag, nullifiers };
}
