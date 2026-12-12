// The server's attachment rows (D19): a file id opens only in its own club, and a club keeps at
// most FILES_KEEP files (the oldest are emptied). Runs on the JSON test store.
import { describe, expect, it } from "vitest";
import { chatFileStore, FILES_KEEP } from "@/lib/chat/fileStore";

const CLUB = "8djZX8ZXDm2pSM7QUSdLtcYt5osRuhk4zRc78sYRV9SB";
const OTHER = "5KwwxCwdBdPj6UsgidCwVZTTUApZ2qpDNDqb9yNyG6up";
const ME = "3ZwLHTyJMRqofCStf2N21xx8hdJeg7MSPs5jPXwRqwBE";
const sealed = { iv: "AAAAAAAAAAAAAAAA", ct: "B".repeat(40) };

describe("chat file store", () => {
  it("returns the file to its own club only", async () => {
    const id = await chatFileStore.put(CLUB, ME, 100, sealed);
    expect(id).toMatch(/^[a-f0-9]{32}$/);
    expect(await chatFileStore.get(CLUB, id)).toEqual({ sender: ME, atSec: 100, sealed });
    expect(await chatFileStore.get(OTHER, id)).toBeNull();
  });
  it("keeps at most FILES_KEEP files per club, emptying the oldest", async () => {
    const club = "7BZwmXrzHErZiGYpZju1ztM9HkdPg7NxkDBWhFQ3ncWx";
    const ids: string[] = [];
    for (let i = 0; i < FILES_KEEP + 1; i++) ids.push(await chatFileStore.put(club, ME, i, sealed));
    expect(await chatFileStore.get(club, ids[0] ?? "")).toBeNull();
    expect(await chatFileStore.get(club, ids[1] ?? "")).not.toBeNull();
    expect(await chatFileStore.get(club, ids[FILES_KEEP] ?? "")).not.toBeNull();
  });
});
