"use client";
// Club setup step 2: the vault registers its private address via Squads proposal #1.
// Until it does, nobody can pay the club privately and the dealer refuses (VAULT_NOT_REGISTERED).
// Shows where setup stands on chain and offers only the next step for this wallet.
import { useCallback, useEffect, useRef, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import type { StoredClub } from "@/lib/club/store";
import type { SetupState } from "@/lib/club/setup";
import { browserConnection, signAndSend, type SendOutcome } from "@/lib/solana/browser";
import { NETWORK, solscanTx } from "@/lib/network";

/** How often the card re-reads setup while it is showing, so one member sees another's step. */
const POLL_MS = 5_000;

interface Problem {
  readonly message: string;
  readonly signature?: string;
}

export function VaultSetup({ club, seed }: { club: StoredClub; seed: Uint8Array }) {
  const { publicKey, signTransaction } = useWallet();
  const [state, setState] = useState<SetupState | undefined>(undefined);
  const [working, setWorking] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<Problem | undefined>(undefined);
  const inFlight = useRef(false);

  const again = useRef(false);

  /**
   * Re-reads setup without blanking the card. A poll that finds a read running is skipped; a
   * re-check after a wallet action (`after`) runs once more when that read is done, because the
   * running read may have started before the transaction landed.
   */
  const refresh = useCallback(
    async (after = false) => {
      if (inFlight.current) {
        if (after) again.current = true;
        return;
      }
      inFlight.current = true;
      try {
        do {
          again.current = false;
          setState(await loadSetup(club, seed));
        } while (again.current);
      } catch (e) {
        setProblem({ message: e instanceof Error ? e.message : String(e) });
      } finally {
        inFlight.current = false;
      }
    },
    [club, seed],
  );

  const registered = state?.kind === "registered";
  useEffect(() => {
    if (registered) return;
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh, registered]);

  async function act(step: "propose" | "approve" | "execute") {
    if (publicKey === null || signTransaction === undefined) return setProblem({ message: "Connect a member wallet first." });
    setProblem(undefined);
    try {
      setWorking("Approve in your wallet…");
      const sent = await runSetupStep(step, club, seed, publicKey, signTransaction);
      if (sent.kind !== "landed") setProblem({ message: outcomeText(sent), signature: sent.signature });
    } catch (e) {
      setProblem({ message: e instanceof Error ? e.message : String(e) });
    } finally {
      setWorking(undefined);
      // Whatever the wallet did, show where setup stands now.
      await refresh(true);
    }
  }

  if (registered) return null;
  return (
    <section className="card">
      <h2>Finish setting up the club</h2>
      <p className="muted">The club&apos;s private account must be registered before anyone can pay it privately. Members vote on it like any other club decision.</p>
      {state === undefined && problem === undefined ? <p className="muted">Checking setup…</p> : null}
      {working === undefined ? null : <p className="muted">{working}</p>}
      {problem === undefined ? null : (
        <p className="error">
          {problem.message}{" "}
          {problem.signature === undefined ? null : (
            <a href={solscanTx(problem.signature)} target="_blank" rel="noreferrer">
              Solscan
            </a>
          )}{" "}
          <button
            className="btn secondary"
            type="button"
            onClick={() => {
              setProblem(undefined);
              void refresh();
            }}
          >
            Check again
          </button>
        </p>
      )}
      {state !== undefined && working === undefined ? <SetupStep state={state} me={publicKey?.toBase58()} onAct={(s) => void act(s)} /> : null}
    </section>
  );
}

function SetupStep({ state, me, onAct }: { state: SetupState; me: string | undefined; onAct: (step: "propose" | "approve" | "execute") => void }) {
  switch (state.kind) {
    case "registered":
      return null;
    case "foreign":
      return <p className="error">{state.detail}</p>;
    case "not_proposed":
      return (
        <button className="btn" type="button" onClick={() => onAct("propose")}>
          Propose setup
        </button>
      );
    case "pending": {
      const tally = `${state.approvedBy.length} of ${state.threshold} approvals`;
      if (state.status === "approved") {
        return (
          <p>
            {tally}.{" "}
            <button className="btn" type="button" onClick={() => onAct("execute")}>
              Finish setup
            </button>
          </p>
        );
      }
      if (state.status === "active") {
        const mine = me !== undefined && state.approvedBy.includes(me);
        return (
          <p>
            {tally}.{" "}
            {mine ? (
              <span className="muted">You approved. Waiting for the others.</span>
            ) : (
              <button className="btn" type="button" onClick={() => onAct("approve")}>
                Approve setup
              </button>
            )}
          </p>
        );
      }
      if (state.status === "executed") return <p className="muted">Setup ran. The registry can take a minute to show it; check again shortly.</p>;
      return <p className="notice">The setup vote is {state.status}. This needs a human: ask the club creator.</p>;
    }
  }
}

async function clubContext(club: StoredClub, seed: Uint8Array) {
  const rings = await import("@/lib/rings/vault");
  const connection = browserConnection(window.location.origin);
  const client = await rings.browserRingsClient(window.location.origin, NETWORK);
  const view = await rings.vaultView(client, club.vault, seed);
  return { connection, client, view, multisigPda: new PublicKey(club.multisig), vaultPda: new PublicKey(club.vault) };
}

async function loadSetup(club: StoredClub, seed: Uint8Array): Promise<SetupState> {
  const setup = await import("@/lib/club/setup");
  const ctx = await clubContext(club, seed);
  return setup.readSetup(ctx.connection, ctx.client, ctx.view, ctx.multisigPda);
}

/** One wallet transaction for this member's next setup step. Shared with the create form. */
export async function runSetupStep(
  step: "propose" | "approve" | "execute",
  club: StoredClub,
  seed: Uint8Array,
  member: PublicKey,
  signTransaction: Parameters<typeof signAndSend>[3],
): Promise<SendOutcome> {
  const setup = await import("@/lib/club/setup");
  const squads = await import("@/lib/squads/instructions");
  const ctx = await clubContext(club, seed);
  if (step === "approve") return signAndSend(ctx.connection, member, [squads.buildApprove(ctx.multisigPda, setup.SETUP_INDEX, member)], signTransaction);
  if (step === "propose") {
    const inner = await setup.expectedRegistration(ctx.client, ctx.view);
    if (inner === "registered") throw new Error("The club's private account is already set up.");
    const ixs = await setup.proposeRegistration(ctx.connection, ctx.multisigPda, ctx.vaultPda, member, inner);
    return signAndSend(ctx.connection, member, ixs, signTransaction);
  }
  const exec = await squads.buildExecute(ctx.connection, ctx.multisigPda, setup.SETUP_INDEX, member);
  if (exec.lookupTableAccounts.length > 0) throw new Error("The setup vote isn't the one Sirri builds, so it wasn't run.");
  const topUp = (await ctx.connection.getBalance(ctx.vaultPda, "confirmed")) < setup.VAULT_SETUP_LAMPORTS ? [setup.fundVault(member, ctx.vaultPda)] : [];
  return signAndSend(ctx.connection, member, [...topUp, ...exec.instructions], signTransaction);
}

export function outcomeText(sent: SendOutcome): string {
  if (sent.kind === "failed") return `It didn't go through: ${sent.error}. Nothing changed.`;
  if (sent.kind === "unknown") return "We couldn't confirm it. Check Solscan before trying again.";
  return "Done.";
}
