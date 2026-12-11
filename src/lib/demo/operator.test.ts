import { describe, expect, it } from "vitest";
import * as multisig from "@sqds/multisig";
import { Keypair, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import { DEMO_OPERATOR, creatorOf, isExampleCreator, type PlainInstruction } from "./operator";

const plain = (ix: TransactionInstruction): PlainInstruction => ({ programId: ix.programId.toBase58(), accounts: ix.keys.map((k) => k.pubkey.toBase58()), data: Uint8Array.from(ix.data) });

function createIx(creator: PublicKey): { ix: TransactionInstruction; multisigPda: string } {
  const createKey = Keypair.generate().publicKey;
  const [multisigPda] = multisig.getMultisigPda({ createKey });
  const ix = multisig.instructions.multisigCreateV2({
    treasury: Keypair.generate().publicKey,
    creator,
    multisigPda,
    configAuthority: null,
    threshold: 1,
    members: [{ key: creator, permissions: multisig.types.Permissions.all() }],
    timeLock: 0,
    createKey,
    rentCollector: null,
  });
  return { ix, multisigPda: multisigPda.toBase58() };
}

describe("example clubs: created by Sirri's operator on chain", () => {
  it("reads the creator from the Squads create instruction the SDK builds", () => {
    const op = new PublicKey(DEMO_OPERATOR);
    const { ix, multisigPda } = createIx(op);
    const other = SystemProgram.transfer({ fromPubkey: op, toPubkey: op, lamports: 1 });
    expect(creatorOf(multisigPda, [plain(other), plain(ix)])).toBe(DEMO_OPERATOR);
    expect(isExampleCreator(creatorOf(multisigPda, [plain(ix)]))).toBe(true);
  });

  it("is not an example club when someone else created it, even with the operator as a member", () => {
    const me = Keypair.generate().publicKey;
    const { ix, multisigPda } = createIx(me);
    expect(isExampleCreator(creatorOf(multisigPda, [plain(ix)]))).toBe(false);
  });

  it("is unknown when the transaction isn't this multisig's creation", () => {
    const { ix } = createIx(new PublicKey(DEMO_OPERATOR));
    expect(creatorOf(Keypair.generate().publicKey.toBase58(), [plain(ix)])).toBeUndefined();
    expect(isExampleCreator(undefined)).toBeUndefined();
    expect(isExampleCreator(null)).toBeUndefined();
  });

  it("matches the SDK's own discriminator for multisigCreateV2", () => {
    expect(Array.from(multisig.generated.multisigCreateV2InstructionDiscriminator)).toEqual([50, 221, 199, 93, 40, 245, 139, 233]);
  });

  it("names a real base58 address (never a placeholder)", () => {
    expect(DEMO_OPERATOR).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  });
});
