"use client";
// The browser side of the club chat (task 14): the session token (kept in this browser; it is
// a server pass, not the club key), reading and sending sealed messages, and what this browser
// has seen (for the unread badge). Every call goes through apiFetch with the club key as a guard.
import { z } from "zod";
import { apiFetch } from "./apiFetch";
import { chatSessionMessage, StoredMessage, type SealedMessage } from "./chat";

const SessionSaved = z.object({ token: z.string(), expiresAtSec: z.number().int() });
const sessionKey = (multisig: string, member: string) => `sirri:chat-session:${multisig}:${member}`;
const seenKey = (multisig: string) => `sirri:chat-seen:${multisig}`;
const nowSec = () => Math.floor(Date.now() / 1000);

export type ChatCall<T> = { ok: true; value: T } | { ok: false; code: string | undefined; status: number };

async function call<T>(url: string, json: unknown, seed: Uint8Array, schema: z.ZodType<T>): Promise<ChatCall<T>> {
  const res = await apiFetch(url, { method: "POST", json }, [seed]);
  const body: unknown = await res.json().catch(() => undefined);
  if (!res.ok) {
    const code = (body as { error?: unknown } | undefined)?.error;
    return { ok: false, code: typeof code === "string" ? code : undefined, status: res.status };
  }
  const parsed = schema.safeParse(body);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, code: undefined, status: res.status };
}

/** A saved session for this club and wallet that has at least a minute left. */
export function savedSession(multisig: string, member: string): string | undefined {
  try {
    const raw = localStorage.getItem(sessionKey(multisig, member));
    const saved = raw === null ? undefined : SessionSaved.safeParse(JSON.parse(raw));
    return saved?.success === true && saved.data.expiresAtSec > nowSec() + 60 ? saved.data.token : undefined;
  } catch {
    return undefined; // unreadable storage: sign again
  }
}

export function forgetSession(multisig: string, member: string): void {
  localStorage.removeItem(sessionKey(multisig, member));
}

/** Any saved, unexpired session for this club (whichever wallet opened it), for the badges. */
export function anySavedSession(multisig: string): string | undefined {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k === null || !k.startsWith(`sirri:chat-session:${multisig}:`)) continue;
    const token = savedSession(multisig, k.slice(`sirri:chat-session:${multisig}:`.length));
    if (token !== undefined) return token;
  }
  return undefined;
}

export async function openChatSession(
  multisig: string,
  member: string,
  sign: (message: Uint8Array) => Promise<Uint8Array>,
  seed: Uint8Array,
): Promise<ChatCall<string>> {
  const issuedAtSec = nowSec();
  const signature = await sign(new TextEncoder().encode(chatSessionMessage(multisig, issuedAtSec)));
  const r = await call("/api/chat/session", { multisig, member, issuedAtSec, signature: btoa(String.fromCharCode(...signature)) }, seed, SessionSaved);
  if (!r.ok) return r;
  localStorage.setItem(sessionKey(multisig, member), JSON.stringify(r.value));
  return { ok: true, value: r.value.token };
}

const ReadReply = z.object({ messages: z.array(StoredMessage), lastId: z.number().int().min(0) });

export function readChat(token: string, after: number, seed: Uint8Array): Promise<ChatCall<z.infer<typeof ReadReply>>> {
  return call("/api/chat/read", { token, after }, seed, ReadReply);
}

export function sendChat(token: string, sealed: SealedMessage, seed: Uint8Array): Promise<ChatCall<{ message: StoredMessage }>> {
  return call("/api/chat/send", { token, ...sealed }, seed, z.object({ message: StoredMessage }));
}

export function lastSeen(multisig: string): number {
  const raw = localStorage.getItem(seenKey(multisig));
  return raw !== null && /^\d+$/.test(raw) ? Number(raw) : 0;
}

export function markSeen(multisig: string, id: number): void {
  if (id > lastSeen(multisig)) localStorage.setItem(seenKey(multisig), String(id));
}

const FileReply = z.object({ sender: z.string(), atSec: z.number().int(), iv: z.string(), ct: z.string() });

/** Uploads one sealed attachment (D19); its new id. */
export function uploadChatFile(token: string, sealed: { iv: string; ct: string }, seed: Uint8Array): Promise<ChatCall<{ id: string }>> {
  return call("/api/chat/file/upload", { token, ...sealed }, seed, z.object({ id: z.string() }));
}

export function readChatFile(token: string, id: string, seed: Uint8Array): Promise<ChatCall<z.infer<typeof FileReply>>> {
  return call("/api/chat/file/read", { token, id }, seed, FileReply);
}
