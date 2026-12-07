// Members approve proposal #1 only if it registers exactly the address their club key derives.
import { describe, expect, it } from "vitest";
import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import { sameInstructions, type StoredInstruction } from "./setup";

const REGISTRY = "regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ";
const VAULT = "7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5";
const RECORD = "B23Z9QuS2YRnx8wikQT52R8XSAkUx4H56ZMxzLXwN5oW";
const SYSTEM = "11111111111111111111111111111111";
const data = Uint8Array.from({ length: 66 }, (_, i) => i);

const expected = [
  new TransactionInstruction({
    programId: new PublicKey(REGISTRY),
    keys: [VAULT, VAULT, RECORD, SYSTEM].map((a, i) => ({ pubkey: new PublicKey(a), isSigner: i < 2, isWritable: i < 3 })),
    data: Buffer.from(data),
  }),
];
const stored: StoredInstruction[] = [{ program: REGISTRY, accounts: [VAULT, VAULT, RECORD, SYSTEM], data }];

describe("setup proposal must be exactly this club's registration", () => {
  it("matches the registration the club key implies", () => {
    expect(sameInstructions(stored, expected)).toBe(true);
  });
  it("refuses a registration of someone else's viewing key (one byte differs)", () => {
    const other = data.slice();
    other[40] = (other[40] ?? 0) ^ 1;
    expect(sameInstructions([{ ...stored[0]!, data: other }], expected)).toBe(false);
  });
  it("refuses an extra instruction riding along", () => {
    expect(sameInstructions([...stored, { program: SYSTEM, accounts: [VAULT, RECORD], data: new Uint8Array(12) }], expected)).toBe(false);
  });
  it("refuses a different program or reordered accounts", () => {
    expect(sameInstructions([{ ...stored[0]!, program: SYSTEM }], expected)).toBe(false);
    expect(sameInstructions([{ ...stored[0]!, accounts: [VAULT, RECORD, VAULT, SYSTEM] }], expected)).toBe(false);
  });
  it("refuses truncated data", () => {
    expect(sameInstructions([{ ...stored[0]!, data: data.slice(0, 65) }], expected)).toBe(false);
  });
});
