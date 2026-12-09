"use client";
// On the club page: put the club on /community, or take it off. A member's wallet signs a
// plain message; the server stores only the club's address, name and theme.
import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { apiFetch } from "@/lib/club/apiFetch";
import { listingMessage, type ListingAction } from "@/lib/community/listing";
import type { StoredClub } from "@/lib/club/store";
import { themeCategory } from "@/lib/coingecko/themes";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { REFUSAL_CODES, type RefusalCode } from "@/core/errors";
import { useToast } from "@/components/ui/Toast";

const isCode = (c: unknown): c is RefusalCode => typeof c === "string" && (REFUSAL_CODES as readonly string[]).includes(c);

export function CommunityListing({ club, seed }: { club: StoredClub; seed: Uint8Array }) {
  const { publicKey, signMessage } = useWallet();
  const [state, setState] = useState<{ busy: boolean; message?: string }>({ busy: false });
  const toast = useToast();

  async function send(action: ListingAction) {
    if (publicKey === null || signMessage === undefined) return setState({ busy: false, message: "Connect your member wallet first." });
    const theme = themeCategory(club.theme) ?? "";
    const fields = { action, multisig: club.multisig, name: action === "list" ? club.name.trim().slice(0, 40) : "", theme: action === "list" ? theme : "", issuedAtSec: Math.floor(Date.now() / 1000) };
    setState({ busy: true, message: "Sign the message in your wallet…" });
    try {
      const signature = await signMessage(new TextEncoder().encode(listingMessage(fields)));
      const res = await apiFetch(
        "/api/community/list",
        { method: "POST", json: { ...fields, member: publicKey.toBase58(), signature: btoa(String.fromCharCode(...signature)) } },
        [seed],
      );
      if (res.ok) {
        toast(action === "list" ? "Listed on /community" : "Taken off /community");
        return setState({ busy: false, message: action === "list" ? "Listed. Anyone can now see its name, theme and public facts; never what it owns." : "Taken off the community page." });
      }
      const body = (await res.json().catch(() => ({}))) as { error?: unknown };
      const message = isCode(body.error) ? REFUSAL_TEXT[body.error] : res.status >= 500 ? `Sirri's server hit an error (${res.status}). Nothing changed; try again in a minute.` : "The server didn't accept that. Try again.";
      toast(message, "error");
      setState({ busy: false, message });
    } catch (e) {
      const message = e instanceof Error && /reject/i.test(e.message) ? "You didn't sign, so nothing changed." : "Something went wrong. Nothing changed.";
      toast(message, "error");
      setState({ busy: false, message });
    }
  }

  return (
    <section className="card">
      <h2>Community page</h2>
      <p className="muted">
        List the club on <Link href="/community">/community</Link> so others can find it. It shows the name, the theme, how many members, its age and how many
        votes it has held. What it owns always shows as &ldquo;Private&rdquo;.
      </p>
      <p>
        <button className="btn" type="button" disabled={state.busy} onClick={() => void send("list")}>
          List this club
        </button>{" "}
        <button className="btn secondary" type="button" disabled={state.busy} onClick={() => void send("unlist")}>
          Take it off
        </button>
      </p>
      {state.message === undefined ? null : <p className="muted">{state.message}</p>}
    </section>
  );
}
