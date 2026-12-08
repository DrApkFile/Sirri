// The club's shares ledger as the server stores it (D8): one AES-GCM ciphertext per entry,
// under an id. Both the id and the key are derived from the club key in the browser, with
// different labels, so the server never sees the club key, the multisig or any amount.
// Works in the browser and in Node (WebCrypto).
import { z } from "zod";
import { isRedemption, type AnyEntry, type LedgerEntry, type PaymentCheck, type RedemptionEntry } from "@/core/shares";

const ID_LABEL = "sirri/ledger-id/v1";
const KEY_LABEL = "sirri/ledger-key/v1";
const IV_BYTES = 12;

export const LEDGER_ID = /^[A-Za-z0-9_-]{43}$/;
export const SEALED = z.strictObject({ iv: z.string().regex(/^[A-Za-z0-9_-]{16}$/), ct: z.string().regex(/^[A-Za-z0-9_-]{1,8000}$/) });
export type Sealed = z.infer<typeof SEALED>;

const enc = new TextEncoder();

function b64u(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64u(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function labelled(label: string, seed: Uint8Array): Promise<Uint8Array> {
  const input = new Uint8Array([...enc.encode(label), ...seed]);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", input));
}

/** Where the server keeps this club's ledger. Knowing it says nothing about which club it is. */
export async function ledgerId(seed: Uint8Array): Promise<string> {
  return b64u(await labelled(ID_LABEL, seed));
}

async function ledgerKey(seed: Uint8Array): Promise<CryptoKey> {
  const raw = await labelled(KEY_LABEL, seed);
  return crypto.subtle.importKey("raw", raw.slice().buffer, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const Digits = z.string().regex(/^(0|[1-9]\d*)$/);
const WireEntry = z.strictObject({
  v: z.literal(1),
  seq: z.number().int().min(0),
  member: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/),
  payMint: z.string().min(1).max(64),
  amountBase: Digits,
  decimals: z.number().int().min(0).max(18),
  price: z.strictObject({ mantissa: Digits, exponent: z.number().int().min(0).max(40), source: z.string().max(200), pricedAtSec: z.number().int() }),
  microUsd: Digits,
  navBeforeMicroUsd: Digits,
  unitsBefore: Digits,
  units: Digits,
  recordedAtSec: z.number().int(),
});

const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const WireRedemption = z.strictObject({
  v: z.literal(1),
  kind: z.literal("redemption"),
  seq: z.number().int().min(0),
  member: Address,
  recipient: Address,
  transactionIndex: Digits,
  payMint: z.string().min(1).max(64),
  amountBase: Digits,
  decimals: z.number().int().min(0).max(18),
  price: z.strictObject({ mantissa: Digits, exponent: z.number().int().min(0).max(40), source: z.string().max(200), pricedAtSec: z.number().int() }),
  payoutMicroUsd: Digits,
  navBeforeMicroUsd: Digits,
  unitsBefore: Digits,
  units: Digits,
  recordedAtSec: z.number().int(),
});

function redemptionToWire(e: RedemptionEntry): z.infer<typeof WireRedemption> {
  return {
    v: 1,
    kind: "redemption",
    seq: e.seq,
    member: e.member,
    recipient: e.recipient,
    transactionIndex: e.transactionIndex.toString(),
    payMint: e.payMint,
    amountBase: e.amountBase.toString(),
    decimals: e.decimals,
    price: { mantissa: e.price.usd.mantissa.toString(), exponent: e.price.usd.exponent, source: e.price.source, pricedAtSec: e.price.pricedAtSec },
    payoutMicroUsd: e.payoutMicroUsd.toString(),
    navBeforeMicroUsd: e.navBeforeMicroUsd.toString(),
    unitsBefore: e.unitsBefore.toString(),
    units: e.units.toString(),
    recordedAtSec: e.recordedAtSec,
  };
}

function redemptionFromWire(w: z.infer<typeof WireRedemption>): RedemptionEntry {
  return {
    kind: "redemption",
    seq: w.seq,
    member: w.member,
    recipient: w.recipient,
    transactionIndex: BigInt(w.transactionIndex),
    payMint: w.payMint,
    amountBase: BigInt(w.amountBase),
    decimals: w.decimals,
    price: { usd: { mantissa: BigInt(w.price.mantissa), exponent: w.price.exponent }, source: w.price.source, pricedAtSec: w.price.pricedAtSec },
    payoutMicroUsd: BigInt(w.payoutMicroUsd),
    navBeforeMicroUsd: BigInt(w.navBeforeMicroUsd),
    unitsBefore: BigInt(w.unitsBefore),
    units: BigInt(w.units),
    recordedAtSec: w.recordedAtSec,
  };
}

function toWire(e: LedgerEntry): z.infer<typeof WireEntry> {
  return {
    v: 1,
    seq: e.seq,
    member: e.member,
    signature: e.signature,
    payMint: e.payMint,
    amountBase: e.amountBase.toString(),
    decimals: e.decimals,
    price: { mantissa: e.price.usd.mantissa.toString(), exponent: e.price.usd.exponent, source: e.price.source, pricedAtSec: e.price.pricedAtSec },
    microUsd: e.microUsd.toString(),
    navBeforeMicroUsd: e.navBeforeMicroUsd.toString(),
    unitsBefore: e.unitsBefore.toString(),
    units: e.units.toString(),
    recordedAtSec: e.recordedAtSec,
  };
}

function fromWire(w: z.infer<typeof WireEntry>): LedgerEntry {
  return {
    seq: w.seq,
    member: w.member,
    signature: w.signature,
    payMint: w.payMint,
    amountBase: BigInt(w.amountBase),
    decimals: w.decimals,
    price: { usd: { mantissa: BigInt(w.price.mantissa), exponent: w.price.exponent }, source: w.price.source, pricedAtSec: w.price.pricedAtSec },
    microUsd: BigInt(w.microUsd),
    navBeforeMicroUsd: BigInt(w.navBeforeMicroUsd),
    unitsBefore: BigInt(w.unitsBefore),
    units: BigInt(w.units),
    recordedAtSec: w.recordedAtSec,
  };
}

/** The entry's sequence number is sealed inside it too, so the server can't move it. */
export async function sealEntry(seed: Uint8Array, entry: AnyEntry): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const wire = isRedemption(entry) ? redemptionToWire(entry) : toWire(entry);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await ledgerKey(seed), enc.encode(JSON.stringify(wire)));
  return { iv: b64u(iv), ct: b64u(new Uint8Array(ct)) };
}

export type Opened = { readonly kind: "entry"; readonly entry: AnyEntry } | { readonly kind: "unreadable"; readonly reason: string };

export async function openEntry(seed: Uint8Array, sealed: Sealed): Promise<Opened> {
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64u(sealed.iv).slice().buffer }, await ledgerKey(seed), fromB64u(sealed.ct).slice().buffer);
  } catch {
    return { kind: "unreadable", reason: "an entry doesn't open with this club key (tampered, or written for another club)" };
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return { kind: "unreadable", reason: "an entry isn't valid JSON" };
  }
  const parsed = WireEntry.safeParse(json);
  if (parsed.success) return { kind: "entry", entry: fromWire(parsed.data) };
  const redemption = WireRedemption.safeParse(json);
  return redemption.success ? { kind: "entry", entry: redemptionFromWire(redemption.data) } : { kind: "unreadable", reason: "an entry has an unexpected shape" };
}

/** One row of the vault's decrypted private history (the Rings SDK's PrivateTransaction, narrowed). */
export interface HistoryRow {
  readonly signature: string;
  readonly direction: "inbound" | "outbound" | "selfTransfer";
  readonly kind: string;
  readonly asset: string;
  readonly amount: bigint;
  /** Where it sits in the chain: slot, then the row's index within it. */
  readonly slot: bigint;
  readonly index: bigint;
}

/**
 * What the vault's own history says each claimed signature brought in: the sum of its inbound
 * private-transfer rows. A signature with none, or with more than one asset, is unconfirmed.
 */
export function paymentChecks(history: readonly HistoryRow[], signatures: readonly string[]): Map<string, PaymentCheck> {
  const out = new Map<string, PaymentCheck>();
  for (const sig of signatures) {
    const rows = history.filter((r) => r.signature === sig && r.direction === "inbound" && r.kind === "privateTransfer");
    const assets = new Set(rows.map((r) => r.asset));
    const [asset] = assets;
    if (rows.length === 0 || asset === undefined) out.set(sig, { kind: "unconfirmed", reason: "the club's private history has no payment with this signature" });
    else if (assets.size > 1) out.set(sig, { kind: "unconfirmed", reason: "this payment brought in more than one token" });
    else out.set(sig, { kind: "confirmed", payMint: asset, amountBase: rows.reduce((s, r) => s + r.amount, 0n) });
  }
  return out;
}
