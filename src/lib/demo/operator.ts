// Example clubs (`npm run seed:demo`) are run by the Sirri team: its operator wallet (below)
// creates each one. A club counts as an example club only when the chain says this wallet created
// it: the `creator` of the Squads multisigCreateV2 instruction in the multisig's first
// transaction. Not by name, membership or a server flag, so a real club can't be passed off as
// one and an example club can't be passed off as real. Pure: the reading is in
// src/lib/community/chain.ts. The secret key lives outside the repo (~/.sirri-demo-wallets).
export const DEMO_OPERATOR = "5KwwxCwdBdPj6UsgidCwVZTTUApZ2qpDNDqb9yNyG6up";

/** The one small line on an example club's own page. */
export const EXAMPLE_LABEL = "Example club";
/** The quiet subheading of /community's "Example clubs" section. */
export const EXAMPLE_SUBHEADING = "Run by the Sirri team to show how clubs work";

const SQUADS_PROGRAM = "SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf";
/** Anchor discriminator of Squads v4 multisigCreateV2. */
const CREATE_V2 = [50, 221, 199, 93, 40, 245, 139, 233];
// multisigCreateV2 accounts: programConfig, treasury, multisig, createKey, creator, systemProgram.
const MULTISIG_AT = 2;
const CREATOR_AT = 4;

/** One top-level instruction, with its account addresses resolved. */
export interface PlainInstruction {
  readonly programId: string;
  readonly accounts: readonly string[];
  readonly data: Uint8Array;
}

/** The wallet that created `multisig`, from its creation transaction; undefined if it isn't one. */
export function creatorOf(multisig: string, instructions: readonly PlainInstruction[]): string | undefined {
  for (const ix of instructions) {
    if (ix.programId !== SQUADS_PROGRAM || ix.data.length < 8) continue;
    if (!CREATE_V2.every((b, i) => ix.data[i] === b)) continue;
    if (ix.accounts[MULTISIG_AT] === multisig) return ix.accounts[CREATOR_AT];
  }
  return undefined;
}

/** True only when the chain names Sirri's operator as the creator; undefined (unread) stays undefined. */
export function isExampleCreator(creator: string | undefined | null): boolean | undefined {
  if (creator === undefined || creator === null) return undefined;
  return creator === DEMO_OPERATOR;
}
