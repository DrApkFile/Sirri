"use client";
// The chat's state: the members-only session, polling (5 s while the Chat tab shows, 15 s while
// hidden, for the badge), optimistic sends with retry, and display names. Same encryption, server
// and checks as before: everything is sealed in this browser with the club key.
import { useCallback, useEffect, useRef, useState } from "react";
import { chatKey, openMessage, sealMessage, sealName, type MessageExtras, type OpenedMessage, type SealedMessage } from "@/lib/club/chat";
import { forgetSession, openChatSession, readChat, readChatFile, savedSession, sendChat, uploadChatFile } from "@/lib/club/chatClient";
import { checkFile, cleanFileName, openFile, sealFile, type FileRef } from "@/lib/club/chatFile";
import type { PendingMessage } from "@/lib/club/chatView";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { REFUSAL_CODES, type RefusalCode } from "@/core/errors";

const POLL_MS = 5_000;
const HIDDEN_POLL_MS = 15_000;
const isCode = (c: unknown): c is RefusalCode => typeof c === "string" && (REFUSAL_CODES as readonly string[]).includes(c);
/** A refusal's own text; a server error without one says so plainly (it changed nothing). */
export const say = (code: string | undefined, fallback: string, status?: number): string =>
  isCode(code) ? REFUSAL_TEXT[code] : status !== undefined && status >= 500 ? `Sirri's server hit an error (${status}). Nothing changed; try again in a minute.` : fallback;

type Sign = ((message: Uint8Array) => Promise<Uint8Array>) | undefined;

export function useChat(multisig: string, seed: Uint8Array, me: string | undefined, visible: boolean) {
  const [token, setToken] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<OpenedMessage[]>([]);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [opening, setOpening] = useState(false);
  const keyRef = useRef<CryptoKey | undefined>(undefined);
  const lastId = useRef(0);

  useEffect(() => {
    setToken(me === undefined ? undefined : savedSession(multisig, me));
    setMessages([]);
    setPending([]);
    lastId.current = 0;
  }, [multisig, me]);

  const key = useCallback(async () => (keyRef.current ??= await chatKey(seed)), [seed]);
  const add = useCallback((opened: readonly OpenedMessage[]) => {
    setMessages((old) => {
      const have = new Set(old.map((m) => m.id));
      const fresh = opened.filter((m) => !have.has(m.id));
      return fresh.length === 0 ? old : [...old, ...fresh].sort((a, b) => a.id - b.id);
    });
  }, []);

  const lostSession = useCallback(() => {
    if (me !== undefined) forgetSession(multisig, me);
    setToken(undefined);
  }, [multisig, me]);

  const pull = useCallback(async () => {
    if (token === undefined) return;
    const r = await readChat(token, lastId.current, seed);
    if (!r.ok) {
      if (r.status === 401 || r.code === "CHAT_NOT_MEMBER") lostSession();
      return setNotice(say(r.code, "Couldn't load new messages. Trying again shortly.", r.status));
    }
    setNotice(undefined);
    if (r.value.messages.length === 0) return;
    const k = await key();
    const opened = await Promise.all(r.value.messages.map((m) => openMessage(k, multisig, m)));
    lastId.current = Math.max(lastId.current, ...opened.map((m) => m.id));
    add(opened);
  }, [token, seed, multisig, key, add, lostSession]);

  useEffect(() => {
    if (token === undefined) return;
    void pull();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void pull();
    }, visible ? POLL_MS : HIDDEN_POLL_MS);
    return () => clearInterval(timer);
  }, [token, visible, pull]);

  async function open(signMessage: Sign) {
    if (me === undefined || signMessage === undefined) return setNotice("Connect your member wallet first.");
    setOpening(true);
    setNotice("Sign the message in your wallet. It moves no money.");
    try {
      const r = await openChatSession(multisig, me, signMessage, seed);
      if (!r.ok) return setNotice(say(r.code, "The server didn't accept that. Try again.", r.status));
      setToken(r.value);
      setNotice(undefined);
    } catch (e) {
      setNotice(e instanceof Error && /reject/i.test(e.message) ? "You didn't sign, so the chat stays closed." : "Something went wrong. Try again.");
    } finally {
      setOpening(false);
    }
  }

  /** Sends one sealed item; the stored message on success, else what went wrong. */
  async function deliver(sealed: SealedMessage): Promise<{ ok: true; message: OpenedMessage } | { ok: false; why: string }> {
    if (token === undefined || me === undefined) return { ok: false, why: "Open the chat first." };
    const r = await sendChat(token, sealed, seed);
    if (!r.ok) {
      if (r.status === 401 || r.code === "CHAT_NOT_MEMBER") lostSession();
      return { ok: false, why: say(r.code, "Not sent. Check your connection and try again.", r.status) };
    }
    return { ok: true, message: await openMessage(await key(), multisig, r.value.message) };
  }

  async function sendText(localId: string, text: string, extras: MessageExtras) {
    setPending((p) => p.map((x) => (x.localId === localId ? { ...x, state: "sending" } : x)));
    try {
      const sent = await deliver(await sealMessage(await key(), multisig, me ?? "", text, extras));
      if (!sent.ok) {
        setNotice(sent.why);
        return setPending((p) => p.map((x) => (x.localId === localId ? { ...x, state: "failed" } : x)));
      }
      add([sent.message]);
      setPending((p) => p.filter((x) => x.localId !== localId));
    } catch {
      setPending((p) => p.map((x) => (x.localId === localId ? { ...x, state: "failed" } : x))); // network error: shown as not sent, with Retry
    }
  }

  function send(text: string, extras: MessageExtras = {}) {
    const localId = crypto.randomUUID();
    setPending((p) => [...p, { localId, text, ...(extras.card === undefined ? {} : { card: extras.card }), ...(extras.file === undefined ? {} : { file: extras.file }), atSec: Math.floor(Date.now() / 1000), state: "sending" }]);
    void sendText(localId, text, extras);
  }

  function retry(localId: string) {
    const p = pending.find((x) => x.localId === localId);
    if (p !== undefined) void sendText(localId, p.text, { ...(p.card === undefined ? {} : { card: p.card }), ...(p.file === undefined ? {} : { file: p.file }) });
  }

  const discard = (localId: string) => setPending((p) => p.filter((x) => x.localId !== localId));

  /** Sets my display name; undefined on success, else why not. */
  async function setName(name: string): Promise<string | undefined> {
    try {
      const sent = await deliver(await sealName(await key(), multisig, me ?? "", name));
      if (!sent.ok) return sent.why;
      add([sent.message]);
      return undefined;
    } catch {
      return "Not saved. Check your connection and try again.";
    }
  }

  /** Seals a picture or PDF here, uploads the ciphertext, then sends a message pointing to it. Undefined on success, else why not. */
  async function sendFile(file: File, caption: string): Promise<string | undefined> {
    if (token === undefined || me === undefined) return "Open the chat first.";
    const bytes = new Uint8Array(await file.arrayBuffer());
    const checked = checkFile(bytes);
    if (!checked.ok) return checked.why === "too-big" ? "That file is over 2 MB." : checked.why === "empty" ? "That file is empty." : "Only pictures (PNG, JPEG, GIF, WebP) and PDFs can be sent.";
    try {
      const up = await uploadChatFile(token, await sealFile(await key(), multisig, me, bytes), seed);
      if (!up.ok) {
        if (up.status === 401 || up.code === "CHAT_NOT_MEMBER") lostSession();
        return say(up.code, "Not sent. Check your connection and try again.", up.status);
      }
      const name = cleanFileName(file.name);
      const ref: FileRef = { t: "file", id: up.value.id, name, kind: checked.kind, size: bytes.length };
      send(caption.trim() === "" ? `Sent ${checked.kind === "application/pdf" ? "a PDF" : "a picture"}: ${name}` : caption.trim(), { file: ref });
      return undefined;
    } catch {
      return "Not sent. Check your connection and try again.";
    }
  }

  /** An attachment's bytes, opened here; undefined if it can't be read or doesn't open. */
  const loadFile = useCallback(
    async (ref: FileRef): Promise<Uint8Array | undefined> => {
      if (token === undefined) return undefined;
      const r = await readChatFile(token, ref.id, seed);
      if (!r.ok) return undefined;
      return openFile(await key(), multisig, r.value.sender, { iv: r.value.iv, ct: r.value.ct }, ref.kind);
    },
    [token, seed, key, multisig],
  );

  return { token, messages, pending, notice, opening, open, send, sendFile, loadFile, retry, discard, setName };
}
