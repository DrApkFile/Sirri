"use client";
// Build step 4 (PRD §12): create the Squads multisig (funding its vault for setup rent) and
// the club key, then propose the vault's registration as proposal #1 (PRD §3.1.5). A
// one-signature club finishes setup here; larger clubs finish it from the club page.
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { buildCreateClub } from "@/lib/squads/instructions";
import { browserConnection, signAndSend } from "@/lib/solana/browser";
import { inviteUrl, toBase64Url } from "@/lib/club/invite";
import { saveClub, type StoredClub } from "@/lib/club/store";
import { fundVault } from "@/lib/club/setup";
import { outcomeText, runSetupStep } from "@/components/VaultSetup";
import { solscanTx } from "@/lib/network";
import { apiFetch } from "@/lib/club/apiFetch";
import { CATEGORIES_PATH, DEFAULT_THEMES, parseCategories, type Category } from "@/lib/coingecko/themes";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { useToast } from "@/components/ui/Toast";

type Phase =
  | { kind: "form" }
  | { kind: "working"; step: string }
  | { kind: "done"; multisig: string; signature: string; invite: string; saved: boolean; setup: SetupResult }
  | { kind: "error"; message: string; signature?: string };

type SetupResult = { kind: "registered" } | { kind: "waiting"; approvalsNeeded: number } | { kind: "unfinished"; message: string };

export function CreateClubForm() {
  const { publicKey, signTransaction } = useWallet();
  const [phase, setPhase] = useState<Phase>({ kind: "form" });
  const toast = useToast();
  const [categories, setCategories] = useState<Category[]>([]);

  // Themes are CoinGecko categories, biggest first; the two defaults work without them.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await apiFetch(`/api/cg${CATEGORIES_PATH}`, { method: "GET" }, []);
        const list = res.ok ? parseCategories((await res.json()) as unknown, 40) : undefined;
        if (!cancelled && list !== undefined) setCategories(list.filter((c) => !DEFAULT_THEMES.some((d) => d.id === c.id)));
      } catch {
        // no list: the two default themes remain
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (publicKey === null || signTransaction === undefined) return setPhase({ kind: "error", message: "Connect a wallet first." });
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name")).trim();
    const theme = String(form.get("theme"));
    const others = String(form.get("members"))
      .split(/[\s,]+/)
      .filter((s) => s !== "");
    let members: PublicKey[];
    try {
      members = [publicKey, ...others.map((s) => new PublicKey(s))];
    } catch {
      return setPhase({ kind: "error", message: "One of the member addresses isn't a Solana address." });
    }
    const unique = [...new Map(members.map((m) => [m.toBase58(), m])).values()];
    const threshold = Math.floor(unique.length / 2) + 1; // majority

    try {
      setPhase({ kind: "working", step: "Preparing the club…" });
      const connection = browserConnection(window.location.origin);
      const club = await buildCreateClub(connection, publicKey, unique, threshold);
      setPhase({ kind: "working", step: "Approve in your wallet…" });
      const fund = fundVault(publicKey, club.vaultPda);
      const sent = await signAndSend(connection, publicKey, [club.instruction, fund], signTransaction, (tx) => tx.sign([club.createKey]));
      if (sent.kind !== "landed") {
        return setPhase({
          kind: "error",
          message: sent.kind === "failed" ? `The club wasn't created: ${sent.error}` : "We couldn't confirm the club was created. Check Solscan before trying again.",
          signature: sent.signature,
        });
      }
      const seed = crypto.getRandomValues(new Uint8Array(32)); // the club key: never leaves browsers
      const multisig = club.multisigPda.toBase58();
      const invite = inviteUrl(window.location.origin, { multisig, seed, name, theme });
      const stored: StoredClub = { multisig, vault: club.vaultPda.toBase58(), seedB64u: toBase64Url(seed), name, theme, inviteUrl: invite };
      const saved = saveClub(stored);
      const setup = await finishSetup(stored, seed, publicKey, signTransaction, threshold, (step) => setPhase({ kind: "working", step }));
      setPhase({ kind: "done", multisig, signature: sent.signature, invite, saved, setup });
    } catch (err) {
      setPhase({ kind: "error", message: friendlySendError(err) });
    }
  }

  if (phase.kind === "done") {
    return (
      <section className="card">
        <h2>Your club is ready</h2>
        <p>Share this link with your members. Keep a copy: it is the only way to see inside the club.</p>
        <p className="mono">{phase.invite}</p>
        <p>
          <button className="btn" type="button" onClick={() => void navigator.clipboard.writeText(phase.invite).then(() => toast("Invite link copied"), () => toast("Couldn't copy: select the link and copy it by hand", "error"))}>
            Copy invite link
          </button>{" "}
          <Link className="btn secondary" href={`/club/${phase.multisig}`}>
            Open club
          </Link>
        </p>
        {phase.saved ? null : <p className="notice">This browser wouldn&apos;t save the club. Keep the link above.</p>}
        <SetupNote setup={phase.setup} />
        <p className="muted">
          <a href={solscanTx(phase.signature)} target="_blank" rel="noreferrer">
            Creation on Solscan
          </a>
        </p>
      </section>
    );
  }

  return (
    <form className="card" onSubmit={(e) => void onSubmit(e)}>
      <label htmlFor="name">Club name</label>
      <input id="name" name="name" required maxLength={40} placeholder="Lagos Five" />
      <label htmlFor="theme">What will you invest in?</label>
      <select id="theme" name="theme" defaultValue="xstocks-ecosystem">
        {DEFAULT_THEMES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
        {categories.length === 0 ? null : (
          <optgroup label="More themes (CoinGecko categories, biggest first)">
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {categories.length === 0 ? null : <CoinGeckoAttribution />}
      <label htmlFor="members">Members&apos; wallet addresses (optional now)</label>
      <textarea id="members" name="members" rows={3} placeholder="One per line. You're added automatically." />
      <p className="muted">Buys need a majority of members to approve.</p>
      {phase.kind === "error" ? (
        <p className="error">
          {phase.message}{" "}
          {phase.signature === undefined ? null : (
            <a href={solscanTx(phase.signature)} target="_blank" rel="noreferrer">
              Solscan
            </a>
          )}
        </p>
      ) : null}
      <button className="btn" type="submit" disabled={phase.kind === "working" || publicKey === null}>
        {phase.kind === "working" ? phase.step : publicKey === null ? "Connect a wallet to start" : "Create club"}
      </button>
    </form>
  );
}

/** Proposes the vault's registration with the creator's approval; executes it when one signature is enough. */
async function finishSetup(
  club: StoredClub,
  seed: Uint8Array,
  creator: PublicKey,
  signTransaction: Parameters<typeof signAndSend>[3],
  threshold: number,
  progress: (step: string) => void,
): Promise<SetupResult> {
  try {
    progress("Setting up the club's private account: approve in your wallet…");
    const proposed = await runSetupStep("propose", club, seed, creator, signTransaction);
    if (proposed.kind !== "landed") return { kind: "unfinished", message: outcomeText(proposed) };
    if (threshold > 1) return { kind: "waiting", approvalsNeeded: threshold - 1 };
    progress("Finishing setup: approve once more in your wallet…");
    const executed = await runSetupStep("execute", club, seed, creator, signTransaction);
    return executed.kind === "landed" ? { kind: "registered" } : { kind: "unfinished", message: outcomeText(executed) };
  } catch (err) {
    return { kind: "unfinished", message: friendlySendError(err) };
  }
}

function SetupNote({ setup }: { setup: SetupResult }) {
  if (setup.kind === "registered") return <p className="muted">The club&apos;s private account is set up.</p>;
  if (setup.kind === "waiting") {
    return (
      <p className="notice">
        One more step: {setup.approvalsNeeded} more member{setup.approvalsNeeded === 1 ? "" : "s"} must approve the club&apos;s setup from the club
        page before it can receive money.
      </p>
    );
  }
  return <p className="notice">The club exists, but its setup didn&apos;t finish ({setup.message}). Open the club to finish it.</p>;
}

/** Turns the common wallet/RPC failures into plain language; anything else is shown as-is. */
function friendlySendError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (text.includes("no record of a prior credit")) {
    return "This wallet has no SOL on the test network. Get some free test SOL at faucet.solana.com (choose Devnet), then try again.";
  }
  if (/user rejected|rejected the request/i.test(text)) return "You cancelled in your wallet. Nothing was sent.";
  if (text.includes('{"error":"off"}')) return "The server's Solana settings are off. Check NEXT_PUBLIC_SOLANA_RINGS_ENABLED=1 in .env.local and restart.";
  return text;
}
