import { describe, expect, it } from "vitest";
import type { SignatureStatus } from "@solana/web3.js";
import { pollSignature, type StatusReader } from "./confirm";

const ok: SignatureStatus = { slot: 1, confirmations: null, err: null, confirmationStatus: "confirmed" };
const processed: SignatureStatus = { ...ok, confirmationStatus: "processed" };

/** A chain whose block height rises by one per read; `statusAt(height, history)` is what the node answers. */
function chain(statusAt: (height: number, history: boolean) => SignatureStatus | null, start = 100) {
  let height = start;
  const calls: string[] = [];
  const rpc: StatusReader = {
    getSignatureStatuses: async (_s, config) => {
      calls.push(config?.searchTransactionHistory === true ? "status+history" : "status");
      return { value: [statusAt(height, config?.searchTransactionHistory === true)] };
    },
    getBlockHeight: async () => {
      calls.push("height");
      return ++height;
    },
  };
  return { rpc, calls };
}
const noSleep = { sleep: async () => {} };

describe("pollSignature (HTTP only, no WebSocket)", () => {
  it("returns landed once the status is confirmed, polling through processed", async () => {
    const { rpc } = chain((h) => (h < 103 ? null : h < 105 ? processed : ok));
    expect(await pollSignature(rpc, "sig", 200, noSleep)).toEqual({ kind: "landed", signature: "sig" });
  });

  it("returns failed with the chain's error", async () => {
    const { rpc } = chain(() => ({ ...ok, err: { InstructionError: [0, "Custom"] } }));
    expect(await pollSignature(rpc, "sig", 200, noSleep)).toMatchObject({ kind: "failed", error: expect.stringContaining("InstructionError") });
  });

  it("at expiry asks the full history once more, and reports a late landing as landed", async () => {
    const { rpc, calls } = chain((_h, history) => (history ? ok : null));
    expect(await pollSignature(rpc, "sig", 102, noSleep)).toEqual({ kind: "landed", signature: "sig" });
    expect(calls.at(-1)).toBe("status+history");
  });

  it("returns unknown only when the blockhash expired and the chain has no record of it", async () => {
    const { rpc, calls } = chain(() => null);
    expect(await pollSignature(rpc, "sig", 102, noSleep)).toEqual({ kind: "unknown", signature: "sig" });
    expect(calls.filter((c) => c === "height")).toHaveLength(3);
  });
});
