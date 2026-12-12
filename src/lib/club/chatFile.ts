// Chat attachments (task 24 step 4, D19): a picture or a PDF of up to 2 MB, sealed in the browser
// with the chat key before upload, stored by the server in its own row as ciphertext. The chat
// message that points to it (sealed like any message) carries its id, name, type and size, so the
// server sees only that a member uploaded so many bytes. Shared by the browser and the server.
import { z } from "zod";

export const FILE_MAX_BYTES = 2 * 1024 * 1024;
/** Base64url of the largest sealed file (bytes + the 16-byte tag). */
export const FILE_CT_MAX = Math.ceil(((FILE_MAX_BYTES + 16) * 4) / 3);
export const FILE_IV = /^[A-Za-z0-9_-]{16}$/;
export const FILE_CT = new RegExp(`^[A-Za-z0-9_-]{24,${FILE_CT_MAX}}$`);
export const FILE_ID = /^[a-f0-9]{32}$/;

export const FILE_KINDS = ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

/** What the bytes are, from their first bytes, never from the file name or the browser's guess. */
export function sniffKind(b: Uint8Array): FileKind | undefined {
  const at = (i: number, bytes: number[]) => bytes.every((x, j) => b[i + j] === x);
  if (at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (at(0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (at(0, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return "image/webp";
  if (at(0, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  return undefined;
}

/** A file name safe to show: no path, no control characters, at most 80 characters. */
export function cleanFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  return clean === "" ? "file" : clean;
}

/** What a chat message says about its attachment (inside the sealed message). */
export const FileRef = z.strictObject({
  t: z.literal("file"),
  id: z.string().regex(FILE_ID),
  name: z.string().min(1).max(80).refine((n) => !/[\u0000-\u001f\u007f\\/]/.test(n), "plain file name"),
  kind: z.enum(FILE_KINDS),
  size: z.number().int().min(1).max(FILE_MAX_BYTES),
});
export type FileRef = z.infer<typeof FileRef>;

export const SealedFile = z.strictObject({ iv: z.string().regex(FILE_IV), ct: z.string().regex(FILE_CT) });
export type SealedFile = z.infer<typeof SealedFile>;

const enc = new TextEncoder();
const buf = (b: Uint8Array): ArrayBuffer => b.slice().buffer;
const aad = (multisig: string, sender: string) => buf(enc.encode(`sirri-chat-file|${multisig}|${sender}`));

function b64u(bytes: Uint8Array): string {
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64u(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export type FileCheck = { ok: true; kind: FileKind } | { ok: false; why: "too-big" | "empty" | "kind" };

export function checkFile(bytes: Uint8Array): FileCheck {
  if (bytes.length === 0) return { ok: false, why: "empty" };
  if (bytes.length > FILE_MAX_BYTES) return { ok: false, why: "too-big" };
  const kind = sniffKind(bytes);
  return kind === undefined ? { ok: false, why: "kind" } : { ok: true, kind };
}

/** Seals a file with the chat key, bound to the club and the uploading member. */
export async function sealFile(key: CryptoKey, multisig: string, sender: string, bytes: Uint8Array): Promise<SealedFile> {
  if (!checkFile(bytes).ok) throw new Error("not a picture or PDF of up to 2 MB");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: aad(multisig, sender) }, key, buf(bytes)));
  return { iv: b64u(iv), ct: b64u(ct) };
}

/** The file's bytes, or undefined if it doesn't open or isn't the kind its message says. */
export async function openFile(key: CryptoKey, multisig: string, sender: string, sealed: SealedFile, expected: FileKind): Promise<Uint8Array | undefined> {
  try {
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf(fromB64u(sealed.iv)), additionalData: aad(multisig, sender) }, key, buf(fromB64u(sealed.ct))));
    return sniffKind(plain) === expected ? plain : undefined;
  } catch {
    return undefined;
  }
}
