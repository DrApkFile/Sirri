"use client";
// "Paste a token": a Solana token address (or a link with one in it), checked as an address and
// against CoinGecko, then its trail page. In the app's top bar and on the Buy sheet.
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { parseMintInput } from "@/lib/trail/mint";
import { coingeckoKnows } from "@/lib/trail/lookup";

export function TokenSearch({ compact = false, label = "Paste a token address" }: { compact?: boolean; label?: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = parseMintInput(text);
    if (!parsed.ok) return setError(parsed.reason === "empty" ? "Paste a Solana token address first." : "That isn't a Solana token address.");
    setBusy(true);
    setError(undefined);
    const known = await coingeckoKnows(parsed.mint);
    setBusy(false);
    if (known.kind === "unknown") return setError("CoinGecko doesn't know this token, so there's no trail to show.");
    if (known.kind === "unreachable") return setError("Couldn't reach CoinGecko. Try again in a moment.");
    setText("");
    router.push(`/trail/${parsed.mint}`);
  }

  return (
    <form className={`token-search${compact ? " compact" : ""}`} onSubmit={(e) => void submit(e)} role="search">
      <label htmlFor={compact ? "token-search-top" : "token-search"} className={compact ? "sr-only" : undefined}>
        {label}
      </label>
      <div className="token-search-row">
        <input
          id={compact ? "token-search-top" : "token-search"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={compact ? "Paste a token address" : "Solana token address or Solscan link"}
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
        />
        <button className={compact ? "btn secondary" : "btn"} type="submit" disabled={busy}>
          {busy ? "Checking…" : "Trail"}
        </button>
      </div>
      {error === undefined ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
