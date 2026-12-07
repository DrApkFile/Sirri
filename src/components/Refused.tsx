// A refusal in plain words, with the technical detail folded away for anyone who needs it.
import type { RefusalCode } from "@/core/errors";
import { REFUSAL_TEXT } from "@/components/refusalText";

export function Refused({ code, detail }: { code: RefusalCode; detail: string }) {
  return (
    <span>
      {REFUSAL_TEXT[code]}{" "}
      <details style={{ display: "inline" }}>
        <summary className="muted">Details</summary>
        <span className="mono">{detail}</span>
      </details>
    </span>
  );
}
