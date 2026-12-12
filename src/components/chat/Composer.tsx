"use client";
// The chat composer: Enter sends, Shift+Enter is a new line, it grows up to about five lines,
// and Send is off while the message is empty or too long.
import { useLayoutEffect, useRef, useState } from "react";
import { checkChatText, CHAT_MAX_CHARS } from "@/lib/club/chat";
import { setTyping } from "./useFillHeight";

const MAX_LINES = 5;
/** The character count shows from here on. */
const COUNT_FROM = CHAT_MAX_CHARS - 100;

export function Composer({ onSend, onFocus, onFile }: { onSend: (text: string) => void; onFocus: () => void; onFile?: (file: File, caption: string) => Promise<string | undefined> }) {
  const [draft, setDraft] = useState("");
  const [fileNote, setFileNote] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState(false);

  async function attach(file: File | undefined) {
    if (file === undefined || onFile === undefined) return;
    setUploading(true);
    setFileNote("Locking and sending the file…");
    const why = await onFile(file, checkChatText(draft).ok ? draft : "");
    setUploading(false);
    setFileNote(why);
    if (why === undefined) setDraft("");
  }
  const ref = useRef<HTMLTextAreaElement>(null);
  const chars = [...draft.trim()].length;
  const ok = checkChatText(draft).ok;

  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const style = getComputedStyle(el);
    const line = Number.parseFloat(style.lineHeight);
    const pad = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
    el.style.height = "auto";
    const max = Number.isFinite(line) ? line * MAX_LINES + pad : 132;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [draft]);

  function send() {
    const checked = checkChatText(draft);
    if (!checked.ok) return;
    onSend(checked.text);
    setDraft("");
    ref.current?.focus();
  }

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {onFile === undefined ? null : (
        <label className={uploading ? "composer-attach busy" : "composer-attach"} title="Send a picture or PDF (up to 2 MB)">
          <span className="sr-only">Attach a picture or PDF</span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp,application/pdf"
            disabled={uploading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              void attach(f);
            }}
          />
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path d="M16.5 6.5l-7.8 7.8a2 2 0 102.8 2.8l7.8-7.8a4 4 0 10-5.6-5.6L5.9 11.5a6 6 0 108.5 8.5l6.4-6.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </label>
      )}
      <label htmlFor="chat-draft" className="sr-only">
        Message
      </label>
      <textarea
        id="chat-draft"
        ref={ref}
        rows={1}
        value={draft}
        maxLength={CHAT_MAX_CHARS * 2}
        placeholder="Message your club"
        enterKeyHint="send"
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => {
          setTyping(true);
          onFocus();
        }}
        onBlur={() => setTyping(false)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send();
        }}
      />
      <button className="composer-send" type="submit" disabled={!ok} aria-label="Send">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M4 12l16-8-6 16-2.5-6.5L4 12z" fill="currentColor" />
        </svg>
      </button>
      {fileNote === undefined ? null : <span className="composer-note">{fileNote}</span>}
      {chars >= COUNT_FROM ? (
        <span className={chars > CHAT_MAX_CHARS ? "composer-count error" : "composer-count"}>
          {chars}/{CHAT_MAX_CHARS.toLocaleString("en-US")}
        </span>
      ) : null}
    </form>
  );
}
