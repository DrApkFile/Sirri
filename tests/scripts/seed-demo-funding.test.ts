import { describe, expect, it } from "vitest";
import type { ParsedTransactionWithMeta, SignatureStatus } from "@solana/web3.js";
import { emptyFunding, fundWallet, transferToWallet, type FundingRecord } from "../../scripts/lib/seedDemo/funding";
import { SeedState } from "../../scripts/lib/seedDemo/state";

const ok: SignatureStatus = { slot: 1, confirmations: null, err: null, confirmationStatus: "confirmed" };

/**
 * A fake devnet: a transfer that is sent lands (unless `drop`), adding its lamports to the balance.
 * Block height rises one per read; blockhashes are valid for 3 reads.
 */
function devnet(opts: { balance: bigint; drop?: boolean; sendThrows?: boolean; landed?: Map<string, bigint> }) {
  let height = 100;
  let balance = opts.balance;
  let n = 0;
  const landed = opts.landed ?? new Map<string, bigint>();
  const sent: bigint[] = [];
  const saves: FundingRecord[] = [];
  const rec = emptyFunding();
  const deps = {
    rpc: {
      getSignatureStatuses: async (sigs: string[]) => ({ value: sigs.map((s) => (landed.has(s) ? ok : null)) }),
      getBlockHeight: async () => ++height,
    },
    balance: async () => balance,
    sign: async (lamports: bigint) => {
      const signature = `sig${++n}`;
      return {
        signature,
        lastValidBlockHeight: height + 3,
        send: async () => {
          sent.push(lamports);
          if (opts.drop !== true) {
            landed.set(signature, lamports);
            balance += lamports;
          }
          if (opts.sendThrows === true) throw new Error("fetch failed");
        },
      };
    },
    save: () => saves.push(structuredClone(rec)),
    log: () => {},
    poll: { sleep: async () => {} },
  };
  return { rec, deps, sent, saves, landed, setBalance: (b: bigint) => (balance = b) };
}

describe("seed:demo funding (resumable, shortfall only, HTTP confirmation)", () => {
  it("sends only the shortfall, records the pending signature before sending, then records the landing", async () => {
    const d = devnet({ balance: 30n });
    await fundWallet(d.rec, 100n, d.deps);
    expect(d.sent).toEqual([70n]);
    expect(d.saves[0]?.pending).toMatchObject({ lamports: "70", signature: "sig1" }); // saved before send
    expect(d.rec).toEqual({ transfers: [{ lamports: "70", signature: "sig1" }], complete: true });
  });

  it("sends nothing to a wallet that already holds enough (an unrecorded earlier transfer landed)", async () => {
    const d = devnet({ balance: 100n });
    await fundWallet(d.rec, 100n, d.deps);
    expect(d.sent).toEqual([]);
    expect(d.rec).toEqual({ transfers: [], complete: true });
  });

  it("never tops up a wallet already marked complete, even after it has spent", async () => {
    const d = devnet({ balance: 5n });
    d.rec.complete = true;
    await fundWallet(d.rec, 100n, d.deps);
    expect(d.sent).toEqual([]);
  });

  it("resumes a pending transfer that landed: recorded, not sent again", async () => {
    const d = devnet({ balance: 100n, landed: new Map([["old", 70n]]) });
    d.rec.pending = { lamports: "70", signature: "old", lastValidBlockHeight: 150 };
    await fundWallet(d.rec, 100n, d.deps);
    expect(d.sent).toEqual([]);
    expect(d.rec).toEqual({ transfers: [{ lamports: "70", signature: "old" }], complete: true });
  });

  it("resumes a pending transfer that never reached the chain: waits for its blockhash to expire, then sends the shortfall once", async () => {
    const d = devnet({ balance: 30n });
    d.rec.pending = { lamports: "70", signature: "lost", lastValidBlockHeight: 102 };
    await fundWallet(d.rec, 100n, d.deps);
    expect(d.sent).toEqual([70n]);
    expect(d.rec.transfers.map((t) => t.signature)).toEqual(["sig1"]);
  });

  it("an ambiguous send (the call threw but the transfer landed) is recorded, never resent", async () => {
    const d = devnet({ balance: 0n, sendThrows: true });
    await fundWallet(d.rec, 100n, d.deps);
    expect(d.sent).toEqual([100n]);
    expect(d.rec).toEqual({ transfers: [{ lamports: "100", signature: "sig1" }], complete: true });
  });

  it("a send that threw and never reached the chain stops the run with nothing pending", async () => {
    const d = devnet({ balance: 0n, sendThrows: true, drop: true });
    await expect(fundWallet(d.rec, 100n, d.deps)).rejects.toThrow(/not on chain/);
    expect(d.sent).toEqual([100n]);
    expect(d.rec.pending).toBeUndefined();
  });

  it("a transfer that failed on chain stops the run instead of retrying", async () => {
    const d = devnet({ balance: 0n });
    d.deps.rpc.getSignatureStatuses = async (sigs: string[]) => ({ value: sigs.map(() => ({ ...ok, err: { InsufficientFundsForFee: null } })) });
    d.rec.pending = { lamports: "100", signature: "bad", lastValidBlockHeight: 150 };
    await expect(fundWallet(d.rec, 100n, d.deps)).rejects.toThrow(/failed on chain/);
    expect(d.sent).toEqual([]);
    expect(d.rec.pending).toBeUndefined();
  });

  it("the state file keeps the funding record's shape (and refuses the old one)", () => {
    const base = { version: 1, network: "devnet", origin: "x", startedAtSec: 0, days: 1, clubs: {}, done: {}, started: {}, notes: {} };
    expect(SeedState.safeParse({ ...base, funded: { operator: { transfers: [], pending: { lamports: "1", signature: "s", lastValidBlockHeight: 9 }, complete: false } } }).success).toBe(true);
    expect(SeedState.safeParse({ ...base, funded: { operator: { lamports: "1", signature: "s" } } }).success).toBe(false);
  });
});

describe("--funding-sent: reading an unrecorded transfer from the chain", () => {
  const FUNDER = "Funder1111111111111111111111111111111111111";
  const OP = "Operator11111111111111111111111111111111111";
  const wallets = new Map([[OP, "operator"]]);
  const tx = (err: unknown, ixs: unknown[]) => ({ meta: { err }, transaction: { message: { instructions: ixs } } }) as unknown as ParsedTransactionWithMeta;
  const transfer = (source: string, destination: string, lamports: number) => ({ program: "system", programId: "11111111111111111111111111111111", parsed: { type: "transfer", info: { source, destination, lamports } } });

  it("finds the funder's transfer to a demo wallet", () => {
    expect(transferToWallet(tx(null, [transfer(FUNDER, OP, 75_000_000)]), FUNDER, wallets)).toEqual({ wallet: "operator", lamports: 75_000_000n });
  });
  it("ignores a missing or failed transaction, another sender, or an unknown destination", () => {
    expect(transferToWallet(null, FUNDER, wallets)).toBeUndefined();
    expect(transferToWallet(tx({ InstructionError: [0, "x"] }, [transfer(FUNDER, OP, 1)]), FUNDER, wallets)).toBeUndefined();
    expect(transferToWallet(tx(null, [transfer(OP, FUNDER, 1)]), FUNDER, wallets)).toBeUndefined();
    expect(transferToWallet(tx(null, [transfer(FUNDER, FUNDER, 1)]), FUNDER, wallets)).toBeUndefined();
  });
});
