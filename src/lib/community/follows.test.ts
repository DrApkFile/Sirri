import { describe, expect, it } from "vitest";
import { parseFollows, toggleFollow } from "./follows";

const A = "5KwwxCwdBdPj6UsgidCwVZTTUApZ2qpDNDqb9yNyG6up";
const B = "8djZX8ZXDm2pSM7QUSdLtcYt5osRuhk4zRc78sYRV9SB";

describe("following clubs (this browser only)", () => {
  it("toggles a club on and off", () => {
    const on = toggleFollow([], { multisig: A, name: "Lagos Five" });
    expect(on).toEqual([{ multisig: A, name: "Lagos Five" }]);
    expect(toggleFollow(on, { multisig: A, name: "Lagos Five" })).toEqual([]);
  });
  it("drops bad entries and duplicates, keeps the rest", () => {
    const text = JSON.stringify([{ multisig: A, name: "a" }, { multisig: "nope", name: "x" }, { multisig: A, name: "dup" }, { multisig: B, name: "b", extra: 1 }, { multisig: B, name: "b" }]);
    expect(parseFollows(text)).toEqual([{ multisig: A, name: "a" }, { multisig: B, name: "b" }]);
    expect(parseFollows("not json")).toEqual([]);
    expect(parseFollows(null)).toEqual([]);
  });
});
