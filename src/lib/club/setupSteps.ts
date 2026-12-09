"use client";
// Club setup's wallet steps (PRD §3.1.5), shared by the create form, the setup card and the demo
// seed script: propose registration as vote #1, approve it, or run it once approved.
import { PublicKey } from "@solana/web3.js";
import type { StoredClub } from "@/lib/club/store";
import { browserConnection, signAndSend, type SendOutcome } from "@/lib/solana/browser";
import { NETWORK } from "@/lib/network";

export async function clubContext(club: StoredClub, seed: Uint8Array) {
  const rings = await import("@/lib/rings/vault");
  const connection = browserConnection(window.location.origin);
  const client = await rings.browserRingsClient(window.location.origin, NETWORK);
  const view = await rings.vaultView(client, club.vault, seed);
  return { connection, client, view, multisigPda: new PublicKey(club.multisig), vaultPda: new PublicKey(club.vault) };
}

/** One wallet transaction for this member's next setup step. */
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
