import { describe, expect, it } from "vitest";
import * as multisig from "@sqds/multisig";
import { Keypair, type Connection } from "@solana/web3.js";
import { buildAddMemberProposal, setupRan } from "./instructions";

// A club's setup is vote #1. A member vote (D20) before it runs would take #1 or make the open
// setup vote stale, so the club could never be set up; the live test of 12 Dec found one.
const club = Keypair.generate().publicKey;
const proposal = (kind: "Active" | "Approved" | "Executed" | "Cancelled") =>
  multisig.accounts.Proposal.fromArgs({ multisig: club, transactionIndex: 1, status: { __kind: kind, timestamp: 1 }, bump: 1, approved: [], rejected: [], cancelled: [] }).serialize()[0];
const multisigAccount = () =>
  multisig.accounts.Multisig.fromArgs({
    createKey: Keypair.generate().publicKey, configAuthority: Keypair.generate().publicKey, threshold: 1, timeLock: 0,
    transactionIndex: 1, staleTransactionIndex: 0, rentCollector: null, bump: 1,
    members: [{ key: Keypair.generate().publicKey, permissions: multisig.types.Permissions.all() }],
  }).serialize()[0];
const connection = (setup: Buffer | null) =>
  ({
    getAccountInfo: async (pda: { equals: (o: unknown) => boolean }) => {
      const [proposalPda] = multisig.getProposalPda({ multisigPda: club, transactionIndex: 1n });
      if (pda.equals(proposalPda)) return setup === null ? null : { data: setup, owner: multisig.PROGRAM_ID, lamports: 1, executable: false };
      return { data: multisigAccount(), owner: multisig.PROGRAM_ID, lamports: 1, executable: false };
    },
  }) as unknown as Connection;

describe("member votes wait for the club's setup", () => {
  it("setupRan is true only once vote #1 has run", async () => {
    expect(await setupRan(connection(null), club)).toBe(false);
    expect(await setupRan(connection(proposal("Active")), club)).toBe(false);
    expect(await setupRan(connection(proposal("Approved")), club)).toBe(false);
    expect(await setupRan(connection(proposal("Cancelled")), club)).toBe(false);
    expect(await setupRan(connection(proposal("Executed")), club)).toBe(true);
  });

  it("refuses to build an add-member vote before the setup has run, and builds it after", async () => {
    const creator = Keypair.generate().publicKey;
    const joiner = Keypair.generate().publicKey;
    await expect(buildAddMemberProposal(connection(proposal("Active")), club, creator, joiner)).rejects.toThrow(/Finish setting up the club first/);
    const built = await buildAddMemberProposal(connection(proposal("Executed")), club, creator, joiner);
    expect(built.transactionIndex).toBe(2n);
    expect(built.instructions).toHaveLength(3);
  });
});
