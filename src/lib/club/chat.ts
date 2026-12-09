// Club chat, end to end encrypted (task 14, D11). The key is HKDF-SHA256 from the club key with
// its own label, separate from the shares ledger's key; each message is AES-256-GCM with a random
// 96-bit nonce, and the club and the sender are bound in as associated data, so the server can't
// move a message to another club or relabel who sent it without it failing to open. The server
// stores and returns only {sender, time, nonce, ciphertext}. Works in the browser and in Node.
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

export type OpenedMessage =
  | { readonly kind: "text"; readonly id: number; readonly sender: string; readonly atSec: number; readonly text: string }
  | { readonly kind: "unreadable"; readonly id: number; readonly sender: string; readonly atSec: number };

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

export async function sealMessage(key: CryptoKey, multisig: string, sender: string, text: string): Promise<SealedMessage> {
  const checked = checkChatText(text);
  if (!checked.ok) throw new RangeError(checked.reason);
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const plain = enc.encode(JSON.stringify({ v: 1, text: checked.text }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: aad(multisig, sender) }, key, buf(plain)));
  return { iv: b64u(iv), ct: b64u(ct) };
}

const Plain = z.strictObject({ v: z.literal(1), text: z.string().min(1) });

/** Opens one stored message. Anything that doesn't decrypt and parse is "unreadable", never guessed. */
export async function openMessage(key: CryptoKey, multisig: string, m: StoredMessage): Promise<OpenedMessage> {
  const meta = { id: m.id, sender: m.sender, atSec: m.atSec };
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(fromB64u(m.iv)), additionalData: aad(multisig, m.sender) }, key, buf(fromB64u(m.ct)));
    const parsed = Plain.safeParse(JSON.parse(dec.decode(plain)));
    if (!parsed.success || !checkChatText(parsed.data.text).ok) return { kind: "unreadable", ...meta };
    return { kind: "text", ...meta, text: parsed.data.text };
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
