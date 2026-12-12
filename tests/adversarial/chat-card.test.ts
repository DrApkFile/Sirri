// Research: a token card shared into a club's chat is sealed like any message.
import { describe, expect, it } from "vitest";
import { chatKey, openMessage, sealMessage, type StoredMessage, type TokenCardData } from "@/lib/club/chat";

const CLUB = "4SMqm7SRtV8aFYy8XAaUxDFu7vWLX4cdHgw5rw12Z5jw";
const ALICE = "FkpDiuhxF4RtLMvsbMdnYyWLsACafqM7u6zUErDrw3f3";
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const seed = new Uint8Array(32).fill(7);
const card: TokenCardData = { t: "token", mint: WIF, symbol: "WIF", name: "dogwifhat", score: 82, priceUsd: "1.234", change24hPct: -3.5, buyable: true, readAtSec: 1_900_000_000 };
const stored = (s: { iv: string; ct: string }): StoredMessage => ({ id: 1, sender: ALICE, atSec: 1_900_000_000, iv: s.iv, ct: s.ct });
const b64uToBytes = (t: string) => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(t.length / 4) * 4, "=")), (c) => c.charCodeAt(0));

describe("research: token cards in the chat", () => {
  it("a member opens the card; the server's ciphertext has neither the token nor the score", async () => {
    const key = await chatKey(seed);
    const sealed = await sealMessage(key, CLUB, ALICE, "Shared WIF", { card });
    const bytes = new TextDecoder("latin1").decode(b64uToBytes(sealed.ct));
    expect(bytes).not.toContain("WIF");
    expect(sealed.ct).not.toContain(WIF);
    const opened = await openMessage(key, CLUB, stored(sealed));
    expect(opened).toMatchObject({ kind: "text", text: "Shared WIF", card });
  });
  it("refuses to seal a card that isn't well formed", async () => {
    const key = await chatKey(seed);
    await expect(sealMessage(key, CLUB, ALICE, "x", { card: { ...card, mint: "not-an-address" } })).rejects.toThrow();
    await expect(sealMessage(key, CLUB, ALICE, "x", { card: { ...card, score: 101 } })).rejects.toThrow();
  });
  it("a plain message still opens with no card", async () => {
    const key = await chatKey(seed);
    const opened = await openMessage(key, CLUB, stored(await sealMessage(key, CLUB, ALICE, "hi")));
    expect(opened.kind).toBe("text");
    expect(opened.kind === "text" ? opened.card : "x").toBeUndefined();
  });
});
