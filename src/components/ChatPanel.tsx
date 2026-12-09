"use client";
// The club's chat (task 14): end to end encrypted with a key from the club key, so only members
// read it. Opening it takes one wallet signature (the server checks membership; it moves no
// money). New messages are checked every 5 seconds while the page is visible.
import { useCallback, useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { chatKey, checkChatText, CHAT_MAX_CHARS, openMessage, sealMessage, type OpenedMessage } from "@/lib/club/chat";
import { forgetSession, lastSeen, markSeen, openChatSession, readChat, savedSession, sendChat } from "@/lib/club/chatClient";
import { shortAddress } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { badgesChanged } from "@/components/shell/useBadges";
import { REFUSAL_CODES, type RefusalCode } from "@/core/errors";

const POLL_MS = 5_000;
/** While the Chat tab isn't showing, new messages are checked less often (for the badge). */
const HIDDEN_POLL_MS = 15_000;
const isCode = (c: unknown): c is RefusalCode => typeof c === "string" && (REFUSAL_CODES as readonly string[]).includes(c);
/** A refusal's own text; a server error without one says so plainly (it changed nothing). */
const say = (code: string | undefined, fallback: string, status?: number) =>
  isCode(code) ? REFUSAL_TEXT[code] : status !== undefined && status >= 500 ? `Sirri's server hit an error (${status}). Nothing changed; try again in a minute.` : fallback;
const time = (sec: number) => new Date(sec * 1000).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });

export function ChatPanel({ club, seed, visible, onUnread }: { club: StoredClub; seed: Uint8Array; visible: boolean; onUnread: (count: number) => void }) {
  const { publicKey, signMessage } = useWallet();
  const me = publicKey?.toBase58();
  const [token, setToken] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<OpenedMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<{ busy: boolean; message?: string }>({ busy: false });
  const keyRef = useRef<CryptoKey | undefined>(undefined);
  const lastId = useRef(0);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    setToken(me === undefined ? undefined : savedSession(club.multisig, me));
    setMessages([]);
    lastId.current = 0;
  }, [club.multisig, me]);

  const key = useCallback(async () => (keyRef.current ??= await chatKey(seed)), [seed]);

  const pull = useCallback(async () => {
    if (token === undefined || me === undefined) return;
    const r = await readChat(token, lastId.current, seed);
    if (!r.ok) {
      if (r.status === 401 || r.code === "CHAT_NOT_MEMBER") {
        forgetSession(club.multisig, me);
        setToken(undefined);
      }
      return setStatus({ busy: false, message: say(r.code, "Couldn't load new messages. Trying again shortly.", r.status) });
    }
    if (r.value.messages.length === 0) return;
    const k = await key();
    const opened = await Promise.all(r.value.messages.map((m) => openMessage(k, club.multisig, m)));
    lastId.current = Math.max(lastId.current, ...opened.map((m) => m.id));
    setMessages((old) => [...old, ...opened.filter((m) => !old.some((o) => o.id === m.id))]);
  }, [token, me, seed, club.multisig, key]);

  useEffect(() => {
    if (token === undefined) return;
    void pull();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void pull();
    }, visible ? POLL_MS : HIDDEN_POLL_MS);
    return () => clearInterval(timer);
  }, [token, visible, pull]);

  useEffect(() => {
    if (!visible) {
      const seen = lastSeen(club.multisig);
      return onUnread(messages.filter((m) => m.id > seen && m.sender !== me).length);
    }
    onUnread(0);
    if (messages.length === 0) return;
    markSeen(club.multisig, lastId.current);
    badgesChanged();
    listRef.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [messages, visible, club.multisig, me, onUnread]);

  async function open() {
    if (me === undefined || signMessage === undefined) return setStatus({ busy: false, message: "Connect your member wallet first." });
    setStatus({ busy: true, message: "Sign the message in your wallet. It moves no money." });
    try {
      const r = await openChatSession(club.multisig, me, signMessage, seed);
      if (!r.ok) return setStatus({ busy: false, message: say(r.code, "The server didn't accept that. Try again.", r.status) });
      setToken(r.value);
      setStatus({ busy: false });
    } catch (e) {
      setStatus({ busy: false, message: e instanceof Error && /reject/i.test(e.message) ? "You didn't sign, so the chat stays closed." : "Something went wrong. Try again." });
    }
  }

  async function send() {
    if (token === undefined || me === undefined) return;
    const checked = checkChatText(draft);
    if (!checked.ok) return setStatus({ busy: false, message: checked.reason });
    setStatus({ busy: true });
    try {
      const r = await sendChat(token, await sealMessage(await key(), club.multisig, me, checked.text), seed);
      if (!r.ok) return setStatus({ busy: false, message: say(r.code, "Not sent. Try again.", r.status) });
      setDraft("");
      setStatus({ busy: false });
      await pull();
    } catch {
      setStatus({ busy: false, message: "Not sent. Try again." });
    }
  }

  const chars = [...draft.trim()].length;
  return (
    <section className="card chat">
      <h2>Chat</h2>
      <p className="muted">
        Only members can read this. Messages are locked in your browser with a key from the club&apos;s invite link; Sirri&apos;s server stores them
        locked and sees only who wrote and when.
      </p>
      {token === undefined ? (
        <p>
          <button className="btn" type="button" disabled={status.busy} onClick={() => void open()}>
            Open the chat
          </button>
          <span className="muted"> One signature in your wallet shows you&apos;re a member. It moves no money.</span>
        </p>
      ) : (
        <>
          <ol className="chat-list" ref={listRef} aria-live="polite">
            {messages.length === 0 ? <li className="muted">No messages yet. Say hello.</li> : null}
            {messages.map((m) => (
              <li key={m.id} className={m.sender === me ? "chat-msg mine" : "chat-msg"}>
                <span className="chat-meta">
                  {m.sender === me ? "You" : shortAddress(m.sender)} · {time(m.atSec)}
                </span>
                {m.kind === "text" ? <span className="chat-text">{m.text}</span> : <span className="chat-text muted">This message can&apos;t be opened (it was changed or isn&apos;t for this club).</span>}
              </li>
            ))}
          </ol>
          <form
            className="chat-form"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label htmlFor="chat-draft" className="sr-only">
              Message
            </label>
            <textarea id="chat-draft" rows={2} value={draft} maxLength={CHAT_MAX_CHARS * 2} onChange={(e) => setDraft(e.target.value)} placeholder="Write to the club…" />
            <div className="chat-send">
              <span className={chars > CHAT_MAX_CHARS ? "error" : "muted"}>
                {chars}/{CHAT_MAX_CHARS.toLocaleString("en-US")}
              </span>
              <button className="btn" type="submit" disabled={status.busy || chars === 0 || chars > CHAT_MAX_CHARS}>
                Send
              </button>
            </div>
          </form>
        </>
      )}
      {status.message === undefined ? null : <p className="muted">{status.message}</p>}
    </section>
  );
}
