// Club chat, end to end encrypted (task 14, D11). The key is HKDF-SHA256 from the club key with
// its own label, separate from the shares ledger's key; each message is AES-256-GCM with a random
// 96-bit nonce, and the club and the sender are bound in as associated data, so the server can't
// move a message to another club or relabel who sent it without it failing to open. The server
// stores and returns only {sender, time, nonce, ciphertext}. Works in the browser and in Node.
import { FileRef } from "./chatFile";
import { z } from "zod";

const SALT = "sirri/chat/v1";
const INFO = "sirri/chat-key/v1";
const IV_BYTES = 12;
/** Longest message, in characters (Unicode code points). */
export const CHAT_MAX_CHARS = 1000;
/** Base64url of the ciphertext for 1,000 characters at JSON's worst case (6 bytes each, "\\u0001"), framing and the 16-byte tag. */
export const CT_MAX_B64 = 8200;
export const CHAT_IV = /^[A-Za-z0-9_-]{16}$/;
export const CHAT_CT = new RegExp(`^[A-Za-z0-9_-]{24,${CT_MAX_B64}}$`);

export const SealedMessage = z.strictObject({ iv: z.string().regex(CHAT_IV), ct: z.string().regex(CHAT_CT) });
export type SealedMessage = z.infer<typeof SealedMessage>;

/** One message as the server returns it: who and when, but not what. */
export const StoredMessage = z.strictObject({
  id: z.number().int().min(1),
  sender: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  atSec: z.number().int(),
  iv: z.string().regex(CHAT_IV),
  ct: z.string().regex(CHAT_CT),
});
export type StoredMessage = z.infer<typeof StoredMessage>;

/**
 * A token card shared from the Research tab: what the sharer saw (CoinGecko's figures and Sirri's
 * score at that moment), sealed like any message. Members open its trail or propose a buy from it.
 */
export const TokenCardData = z.strictObject({
  t: z.literal("token"),
  mint: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  symbol: z.string().max(24),
  name: z.string().max(64),
  score: z.number().int().min(0).max(100).nullable(),
  priceUsd: z.string().regex(/^\d+(\.\d+)?([eE][-+]?\d+)?$/).max(40).nullable(),
  change24hPct: z.number().finite().nullable(),
  /** Passed Sirri's buy bar when shared. */
  buyable: z.boolean(),
  /** When the figures were read (unix seconds). */
  readAtSec: z.number().int().nonnegative(),
});
export type TokenCardData = z.infer<typeof TokenCardData>;

/** What a message may carry besides its text. */
export interface MessageExtras {
  readonly card?: TokenCardData;
  readonly file?: FileRef;
}

export type OpenedMessage =
  | { readonly kind: "text"; readonly id: number; readonly sender: string; readonly atSec: number; readonly text: string; readonly card?: TokenCardData; readonly file?: FileRef }
  /** The sender's display name in this club (the newest one counts). Sealed like a message, so only members read it. */
  | { readonly kind: "name"; readonly id: number; readonly sender: string; readonly atSec: number; readonly name: string }
  | { readonly kind: "unreadable"; readonly id: number; readonly sender: string; readonly atSec: number };

const Plain = z.union([
  z.strictObject({ v: z.literal(1), text: z.string().min(1), card: TokenCardData.optional(), file: FileRef.optional() }),
  z.strictObject({ v: z.literal(1), name: z.string().min(1) }),
]);

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

function b64u(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64u(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

const buf = (b: Uint8Array): ArrayBuffer => b.slice().buffer;

/** The chat key for a club. Not extractable: it can encrypt and decrypt, never be read out. */
export async function chatKey(seed: Uint8Array): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey("raw", buf(seed), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: buf(enc.encode(SALT)), info: buf(enc.encode(INFO)) },
    ikm,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

const aad = (multisig: string, sender: string): ArrayBuffer => buf(enc.encode(`${SALT}\nclub:${multisig}\nfrom:${sender}`));

export type CheckedText = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly reason: string };

/** A message must be 1-1,000 characters of text once trimmed. */
export function checkChatText(raw: string): CheckedText {
  const text = raw.trim();
  if (text === "") return { ok: false, reason: "Write something first." };
  if ([...text].length > CHAT_MAX_CHARS) return { ok: false, reason: `Keep it to ${CHAT_MAX_CHARS.toLocaleString("en-US")} characters.` };
  return { ok: true, text };
}

/** Longest display name, in characters. */
export const NAME_MAX_CHARS = 24;

/** A display name: 1-24 characters once trimmed and its spaces collapsed, no control or text-direction characters (which could disguise one member as another). */
export function checkDisplayName(raw: string): CheckedText {
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (name === "") return { ok: false, reason: "Write a name first." };
  if (/[\p{Cc}\u200E\u200F\u202A-\u202E\u2066-\u2069]/u.test(name)) return { ok: false, reason: "Use letters, numbers, spaces and emoji." };
  if ([...name].length > NAME_MAX_CHARS) return { ok: false, reason: `Keep it to ${NAME_MAX_CHARS} characters.` };
  return { ok: true, text: name };
}

export async function sealMessage(key: CryptoKey, multisig: string, sender: string, text: string, extras: MessageExtras = {}): Promise<SealedMessage> {
  const checked = checkChatText(text);
  if (!checked.ok) throw new RangeError(checked.reason);
  const card = extras.card === undefined ? undefined : TokenCardData.parse(extras.card);
  const file = extras.file === undefined ? undefined : FileRef.parse(extras.file);
  return seal(key, multisig, sender, { v: 1, text: checked.text, ...(card === undefined ? {} : { card }), ...(file === undefined ? {} : { file }) });
}

/** Seals the sender's display name for the club, with the same key and binding as a message. */
export async function sealName(key: CryptoKey, multisig: string, sender: string, name: string): Promise<SealedMessage> {
  const checked = checkDisplayName(name);
  if (!checked.ok) throw new RangeError(checked.reason);
  return seal(key, multisig, sender, { v: 1, name: checked.text });
}

async function seal(key: CryptoKey, multisig: string, sender: string, body: z.infer<typeof Plain>): Promise<SealedMessage> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = enc.encode(JSON.stringify(body));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: aad(multisig, sender) }, key, buf(plain)));
  return { iv: b64u(iv), ct: b64u(ct) };
}


/** Opens one stored message. Anything that doesn't decrypt and parse is "unreadable", never guessed. */
export async function openMessage(key: CryptoKey, multisig: string, m: StoredMessage): Promise<OpenedMessage> {
  const meta = { id: m.id, sender: m.sender, atSec: m.atSec };
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(fromB64u(m.iv)), additionalData: aad(multisig, m.sender) }, key, buf(fromB64u(m.ct)));
    const parsed = Plain.safeParse(JSON.parse(dec.decode(plain)));
    if (!parsed.success) return { kind: "unreadable", ...meta };
    if ("name" in parsed.data) {
      const name = checkDisplayName(parsed.data.name);
      return name.ok && name.text === parsed.data.name ? { kind: "name", ...meta, name: name.text } : { kind: "unreadable", ...meta }; // only a clean name is shown
    }
    if (!checkChatText(parsed.data.text).ok) return { kind: "unreadable", ...meta };
    return { kind: "text", ...meta, text: parsed.data.text, ...(parsed.data.card === undefined ? {} : { card: parsed.data.card }), ...(parsed.data.file === undefined ? {} : { file: parsed.data.file }) };
  } catch {
    return { kind: "unreadable", ...meta }; // wrong key, tampered, moved or relabelled: shown as unreadable
  }
}

// ---- the members-only session ----

/** A signed chat session lasts this long either side of the server's clock when opened. */
export const CHAT_SIGN_WINDOW_SEC = 600;

/** The plain text a member's wallet signs once to open the chat (it moves no money). */
export function chatSessionMessage(multisig: string, issuedAtSec: number): string {
  return `Sirri: open my club's chat.\nThis moves no money. Sirri's server checks that you're a member; it can't read the messages.\nClub: ${multisig}\nAt: ${issuedAtSec}`;
}
