import { describe, expect, it } from "vitest";
import { SLOT_MARGIN, chooseRecentSlot, isNotRecentSlot, parseSlotHashes, withRecentSlotRetry } from "./recentSlot";

/** SlotHashes-shaped bytes for these slots (newest first), with zeroed hashes. */
function slotHashesData(slots: bigint[]): Uint8Array {
  const data = new Uint8Array(8 + slots.length * 40);
  const view = new DataView(data.buffer);
  view.setBigUint64(0, BigInt(slots.length), true);
  slots.forEach((s, i) => view.setBigUint64(8 + i * 40, s, true));
  return data;
}

const notRecent = (slot: bigint) =>
  Object.assign(new Error("Simulation failed. Message: Transaction simulation failed: Error processing Instruction 0: invalid instruction data."), {
    logs: ["Program AddressLookupTab1e1111111111111111111111111 invoke [1]", "Program log: Instruction: CreateLookupTable", `${slot} is not a recent slot`],
  });

describe("lookup table recent slot", () => {
  it("reads SlotHashes entries newest first, ignoring a cut-off tail", () => {
    const full = slotHashesData([105n, 104n, 102n]);
    expect(parseSlotHashes(full)).toEqual([105n, 104n, 102n]);
    expect(parseSlotHashes(full.slice(0, 8 + 40 * 2 + 10))).toEqual([105n, 104n]);
    expect(parseSlotHashes(new Uint8Array(4))).toEqual([]);
  });

  it("steps back a margin inside SlotHashes when finalized is at the tip", () => {
    const hashes = Array.from({ length: 64 }, (_, i) => 1_000n - BigInt(i));
    // finalized read from a node ahead of the one whose SlotHashes we see
    expect(chooseRecentSlot(1_002n, hashes)).toBe(1_000n - BigInt(SLOT_MARGIN));
  });

  it("keeps the finalized slot when it is already behind the margin", () => {
    const hashes = Array.from({ length: 64 }, (_, i) => 1_000n - BigInt(i));
    expect(chooseRecentSlot(950n, hashes)).toBe(950n);
  });

  it("skips slots with no block and falls back to finalized when SlotHashes can't help", () => {
    const hashes = Array.from({ length: 40 }, (_, i) => 1_000n - BigInt(2 * i)); // every other slot skipped
    expect(chooseRecentSlot(969n, hashes)).toBe(968n);
    expect(chooseRecentSlot(500n, hashes)).toBe(500n);
    expect(chooseRecentSlot(990n, [])).toBe(990n);
  });

  it("recognises the program's refusal in the logs or the message, and nothing else", () => {
    expect(isNotRecentSlot(notRecent(530621779n))).toBe(true);
    expect(isNotRecentSlot(Object.assign(new Error("x"), { transactionLogs: ["530623633 is not a recent slot"] }))).toBe(true);
    expect(isNotRecentSlot(new Error("530621779 is not a recent slot"))).toBe(true);
    expect(isNotRecentSlot(new Error("Blockhash not found"))).toBe(false);
    expect(isNotRecentSlot("insufficient funds")).toBe(false);
  });

  it("retries once with a fresh slot after 'is not a recent slot'", async () => {
    const reads = [530621779n, 530621800n];
    const tried: bigint[] = [];
    const out = await withRecentSlotRetry(
      async () => reads.shift() ?? -1n,
      async (slot) => {
        tried.push(slot);
        if (tried.length === 1) throw notRecent(slot);
        return `table@${slot}`;
      },
    );
    expect(out).toBe("table@530621800");
    expect(tried).toEqual([530621779n, 530621800n]);
  });

  it("gives up after the second refusal, naming both slots", async () => {
    const reads = [530621779n, 530623633n];
    let attempts = 0;
    await expect(
      withRecentSlotRetry(
        async () => reads.shift() ?? -1n,
        async (slot) => {
          attempts++;
          throw notRecent(slot);
        },
      ),
    ).rejects.toThrow(/530621779 and 530623633 as not recent/);
    expect(attempts).toBe(2);
  });

  it("doesn't retry other failures", async () => {
    let attempts = 0;
    await expect(
      withRecentSlotRetry(
        async () => 1n,
        async () => {
          attempts++;
          throw new Error("insufficient lamports");
        },
      ),
    ).rejects.toThrow("insufficient lamports");
    expect(attempts).toBe(1);
  });
});
