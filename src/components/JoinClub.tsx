"use client";
// Reads the club key from the #fragment (which the server never receives) and keeps
// it in this browser.
import { useEffect, useState } from "react";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import * as multisigSdk from "@sqds/multisig";
import { parseInvite, toBase64Url } from "@/lib/club/invite";
import { saveClub } from "@/lib/club/store";
import { REFUSAL_TEXT } from "@/components/refusalText";

type View = { kind: "reading" } | { kind: "joined"; name: string; saved: boolean } | { kind: "bad"; message: string };

export function JoinClub({ multisig }: { multisig: string }) {
  const [view, setView] = useState<View>({ kind: "reading" });
  useEffect(() => {
    const invite = parseInvite(multisig, window.location.hash);
    if (!invite.ok) return setView({ kind: "bad", message: REFUSAL_TEXT[invite.code] });
    const [vault] = multisigSdk.getVaultPda({ multisigPda: new PublicKey(multisig), index: 0 });
    const saved = saveClub({
      multisig,
      vault: vault.toBase58(),
      seedB64u: toBase64Url(invite.value.seed),
      name: invite.value.name,
      theme: invite.value.theme,
      inviteUrl: window.location.href,
    });
    setView({ kind: "joined", name: invite.value.name, saved });
  }, [multisig]);

  if (view.kind === "reading") return <p className="muted">Opening invite…</p>;
  if (view.kind === "bad") return <p className="error">{view.message}</p>;
  return (
    <section className="card">
      <h1>You&apos;re in {view.name}</h1>
      <p>This browser can now see inside the club.</p>
      {view.saved ? null : <p className="notice">This browser wouldn&apos;t save the club. Keep the invite link.</p>}
      <Link className="btn" href={`/club/${multisig}`}>
        Open the club
      </Link>
    </section>
  );
}
