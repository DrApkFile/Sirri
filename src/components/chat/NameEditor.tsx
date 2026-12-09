"use client";
// "You appear as …" with a way to change it. The name is sealed with the club key like a message.
import { useState } from "react";
import { checkDisplayName, NAME_MAX_CHARS } from "@/lib/club/chat";

export function NameEditor({ current, hasName, onSave }: { current: string; hasName: boolean; onSave: (name: string) => Promise<string | undefined> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);

  if (!editing) {
    return (
      <p className="room-me">
        You appear as <strong>{current}</strong>.{" "}
        <button
          className="link-btn"
          type="button"
          onClick={() => {
            setDraft(hasName ? current : "");
            setError(undefined);
            setEditing(true);
          }}
        >
          {hasName ? "Change name" : "Set your name"}
        </button>
      </p>
    );
  }

  async function save() {
    const checked = checkDisplayName(draft);
    if (!checked.ok) return setError(checked.reason);
    setBusy(true);
    const failed = await onSave(checked.text);
    setBusy(false);
    if (failed !== undefined) return setError(failed);
    setEditing(false);
  }

  return (
    <form
      className="room-name-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor="chat-name" className="sr-only">
        Your name in this club
      </label>
      <input id="chat-name" value={draft} maxLength={NAME_MAX_CHARS} autoFocus placeholder="Your name in this club" onChange={(e) => setDraft(e.target.value)} />
      <button className="btn" type="submit" disabled={busy || !checkDisplayName(draft).ok}>
        Save
      </button>
      <button className="btn secondary" type="button" disabled={busy} onClick={() => setEditing(false)}>
        Cancel
      </button>
      <span className="muted room-name-note">{error ?? `Up to ${NAME_MAX_CHARS} characters. Only members see it.`}</span>
    </form>
  );
}
