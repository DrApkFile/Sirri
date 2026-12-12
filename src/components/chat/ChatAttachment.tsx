"use client";
// A picture or PDF in a chat message (D19): fetched as ciphertext and opened in this browser with
// the chat key. Pictures show inline; a PDF is saved to the device rather than opened in a tab.
// Its type was checked from its own bytes when it was opened, never taken from the name.
import { useEffect, useState } from "react";
import type { FileRef } from "@/lib/club/chatFile";

const sizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

type State = { kind: "idle" } | { kind: "loading" } | { kind: "ready"; url: string } | { kind: "failed" };

export function ChatAttachment({ file, load }: { file: FileRef; load: (ref: FileRef) => Promise<Uint8Array | undefined> }) {
  const image = file.kind !== "application/pdf";
  const [state, setState] = useState<State>({ kind: "idle" });

  async function fetchIt() {
    setState({ kind: "loading" });
    const bytes = await load(file).catch(() => undefined);
    if (bytes === undefined) return setState({ kind: "failed" });
    setState({ kind: "ready", url: URL.createObjectURL(new Blob([bytes.slice().buffer], { type: file.kind })) });
  }

  useEffect(() => {
    if (image) void fetchIt();
    // Load a picture once per message; the file id never changes for a message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id]);

  useEffect(() => () => {
    if (state.kind === "ready") URL.revokeObjectURL(state.url);
  }, [state]);

  if (image) {
    return (
      <div className="chat-file">
        {state.kind === "ready" ? <img className="chat-file-img" src={state.url} alt={file.name} /> : null}
        {state.kind === "loading" || state.kind === "idle" ? <span className="muted chat-file-wait">Opening the picture…</span> : null}
        {state.kind === "failed" ? <span className="muted">This picture can&apos;t be opened (it was removed to make room, or changed).</span> : null}
      </div>
    );
  }
  return (
    <div className="chat-file chat-file-pdf">
      <span className="chat-file-name">
        PDF · {file.name} · {sizeText(file.size)}
      </span>
      {state.kind === "ready" ? (
        <a className="btn secondary small" href={state.url} download={file.name}>
          Save PDF
        </a>
      ) : (
        <button className="btn secondary small" type="button" disabled={state.kind === "loading"} onClick={() => void fetchIt()}>
          {state.kind === "loading" ? "Opening…" : state.kind === "failed" ? "Try again" : "Open"}
        </button>
      )}
    </div>
  );
}
