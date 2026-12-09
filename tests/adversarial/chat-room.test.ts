// The chat room: display names are sealed like messages (members only, bound to their sender),
// club events come from the club's own records, and the room's layout.
import { describe, expect, it } from "vitest";
import { chatKey, checkDisplayName, NAME_MAX_CHARS, openMessage, sealMessage, sealName, type OpenedMessage, type StoredMessage } from "@/lib/club/chat";
import { displayName, namesFrom } from "@/lib/club/names";
import { assetWords, buildClubEvents, usdShort, type BuyTerms, type VoteRecord } from "@/lib/club/clubEvents";
import { AVATAR_COLORS, avatarColor, avatarInitial, buildRoom, dayLabel, type RoomItem } from "@/lib/club/chatView";
import type { AnyEntry } from "@/core/shares";
import { TEST_MIRRORS } from "@/lib/dealer/inventory";

const CLUB = "4SMqm7SRtV8aFYy8XAaUxDFu7vWLX4cdHgw5rw12Z5jw";
const ANA = "FkpDiuhxF4RtLMvsbMdnYyWLsACafqM7u6zUErDrw3f3";
const BEN = "AtQpGGfHydjU877goX2fAexeDTKQYj3a1xeakgDwxrGV";
const DAMI = "CXUb85aJcEtr985Qec4q98DTh1PDYnHKnQFKgFY7LeD9";
const seed = new Uint8Array(32).fill(7);
const stored = (s: { iv: string; ct: string }, sender: string, id = 1, atSec = 1_900_000_000): StoredMessage => ({ id, sender, atSec, iv: s.iv, ct: s.ct });

describe("display names", () => {
  it("a name is sealed with the club key and opens as a name, not as a message", async () => {
    const key = await chatKey(seed);
    const sealed = await sealName(key, CLUB, ANA, "  Ana   K ");
    expect(sealed.ct).not.toContain("Ana");
    expect(await openMessage(key, CLUB, stored(sealed, ANA))).toMatchObject({ kind: "name", name: "Ana K", sender: ANA });
  });

  it("nobody can set another member's name: a name relabelled to another sender, club or key is unreadable", async () => {
    const key = await chatKey(seed);
    const sealed = await sealName(key, CLUB, ANA, "Ana");
    expect((await openMessage(key, CLUB, stored(sealed, BEN))).kind).toBe("unreadable");
    expect((await openMessage(key, "AqF5gAGgT6juFdvmgoVNRYRdVPvNAUngiuktAtyH2bzL", stored(sealed, ANA))).kind).toBe("unreadable");
    expect((await openMessage(await chatKey(new Uint8Array(32).fill(8)), CLUB, stored(sealed, ANA))).kind).toBe("unreadable");
  });

  it(`names are 1 to ${NAME_MAX_CHARS} characters, without control or text-direction characters`, async () => {
    expect(checkDisplayName("x".repeat(NAME_MAX_CHARS))).toEqual({ ok: true, text: "x".repeat(NAME_MAX_CHARS) });
    expect(checkDisplayName("x".repeat(NAME_MAX_CHARS + 1)).ok).toBe(false);
    expect(checkDisplayName("   ").ok).toBe(false);
    expect(checkDisplayName("Ana‮nib").ok).toBe(false);
    expect(checkDisplayName("A\u0000na").ok).toBe(false);
    expect(checkDisplayName("Dami 🌱").ok).toBe(true);
    await expect(sealName(await chatKey(seed), CLUB, ANA, "x".repeat(25))).rejects.toThrow(RangeError);
  });

  it("the newest name per member wins; members without one show a shortened address", () => {
    const msgs: OpenedMessage[] = [
      { kind: "name", id: 3, sender: ANA, atSec: 3, name: "Ana 2" },
      { kind: "name", id: 1, sender: ANA, atSec: 1, name: "Ana" },
      { kind: "text", id: 2, sender: BEN, atSec: 2, text: "hi" },
    ];
    const names = namesFrom(msgs);
    expect(displayName(names, ANA)).toBe("Ana 2");
    expect(displayName(names, BEN)).toBe("AtQp…xrGV");
  });

  it("a message still opens as text", async () => {
    const key = await chatKey(seed);
    expect(await openMessage(key, CLUB, stored(await sealMessage(key, CLUB, BEN, "hello"), BEN))).toMatchObject({ kind: "text", text: "hello" });
  });
});

const MIRROR = TEST_MIRRORS[0]!.devnetMint;
const price = { usd: { mantissa: 1n, scale: 0 }, source: "coingecko", pricedAtSec: 0 } as never;
const pay = (seq: number, member: string, units: bigint, at: number): AnyEntry =>
  ({ seq, member, signature: `sig${seq}`, payMint: "SOL", amountBase: 1n, decimals: 9, price, microUsd: 1n, navBeforeMicroUsd: 0n, unitsBefore: 0n, units, recordedAtSec: at }) as AnyEntry;
const cashOut = (seq: number, member: string, units: bigint, index: bigint, at: number): AnyEntry =>
  ({ kind: "redemption", seq, member, recipient: member, transactionIndex: index, payMint: "SOL", amountBase: 1n, decimals: 9, price, payoutMicroUsd: 1n, navBeforeMicroUsd: 0n, unitsBefore: 0n, units, recordedAtSec: at }) as AnyEntry;
const vote = (index: bigint, status: string, atSec: number | null, creator?: string): VoteRecord => ({ index, status, atSec, creator });
const buy = (usdMicro: bigint, boundAtSec: number): BuyTerms => ({ usdMicro, assetMint: MIRROR, label: "Tokenized S&P 500 (SPYx), test mirror", boundAtSec });

describe("club events in the chat", () => {
  it("builds money, buy and cash-out lines from the club's own records, oldest first", () => {
    const events = buildClubEvents(
      [pay(0, BEN, 1000n, 100), pay(1, DAMI, 400n, 110), cashOut(2, DAMI, 100n, 4n, 400)],
      [vote(3n, "Executed", 300, ANA), vote(4n, "Executed", 500, DAMI)],
      new Map([["3", buy(2_000_000n, 200)]]),
    );
    expect(events.map((e) => [e.actor, e.text, e.vote])).toEqual([
      [BEN, "added money", undefined],
      [DAMI, "added money", undefined],
      [ANA, "proposed a $2 buy of tokenized S&P 500 (SPYx, test mirror)", 3n],
      [undefined, "Buy completed", 3n],
      [DAMI, "proposed a 25% cash-out", 4n],
      [undefined, "Cash-out paid", 4n],
    ]);
  });

  it("says 'about' for a share that isn't a whole percent, and no percent when an earlier cash-out's outcome is unknown", () => {
    const a = buildClubEvents([pay(0, DAMI, 300n, 1), cashOut(1, DAMI, 100n, 2n, 2)], [], new Map());
    expect(a.find((e) => e.kind === "cashout")?.text).toBe("proposed a cash-out of about 33%");
    const b = buildClubEvents([pay(0, DAMI, 400n, 1), cashOut(1, DAMI, 100n, 2n, 2), cashOut(2, DAMI, 100n, 3n, 3)], [], new Map());
    expect(b.filter((e) => e.kind === "cashout").map((e) => e.text)).toEqual(["proposed a 25% cash-out", "proposed a cash-out"]);
  });

  it("a cancelled earlier cash-out gives its units back for the next one's percent", () => {
    const e = buildClubEvents([pay(0, DAMI, 400n, 1), cashOut(1, DAMI, 100n, 2n, 2), cashOut(2, DAMI, 100n, 3n, 3)], [vote(2n, "Cancelled", 2), vote(3n, "Active", 3)], new Map());
    expect(e.map((x) => x.text)).toEqual(["added money", "proposed a 25% cash-out", "Cash-out cancelled", "proposed a 25% cash-out"]);
  });

  it("leaves out votes with no attached price that aren't cash-outs (setup, unknown), and never invents an amount", () => {
    const e = buildClubEvents([], [vote(2n, "Executed", 10, ANA), vote(3n, "Active", 20, ANA)], new Map());
    expect(e).toEqual([]);
  });

  it("an unreadable creator still shows the buy, without a name", () => {
    const e = buildClubEvents([], [vote(3n, "Active", 20, undefined)], new Map([["3", buy(1_500_000n, 15)]]));
    expect(e[0]).toMatchObject({ actor: undefined, text: "A $1.50 buy of tokenized S&P 500 (SPYx, test mirror) was proposed" });
  });

  it("formats dollars and assets plainly", () => {
    expect(usdShort(2_000_000n)).toBe("$2");
    expect(usdShort(2_500_000n)).toBe("$2.50");
    expect(assetWords("Other111", "Some Token")).toBe("Some Token");
  });
});

describe("the room's layout", () => {
  const now = new Date(2026, 11, 9, 15, 0, 0);
  const at = (d: Date) => Math.floor(d.getTime() / 1000);
  const today = at(new Date(2026, 11, 9, 10, 0, 0));
  const yesterday = at(new Date(2026, 11, 8, 10, 0, 0));
  const text = (id: number, sender: string, atSec: number, t = "x"): OpenedMessage => ({ kind: "text", id, sender, atSec, text: t });
  const kinds = (items: RoomItem[]) => items.map((i) => (i.kind === "msg" ? `msg:${i.first ? "F" : ""}${i.last ? "L" : ""}` : i.kind === "day" ? `day:${i.label}` : i.kind));

  it("labels days Today, Yesterday, then a date", () => {
    expect(dayLabel(today, now)).toBe("Today");
    expect(dayLabel(yesterday, now)).toBe("Yesterday");
    expect(dayLabel(at(new Date(2026, 11, 1, 10)), now, "en-GB")).toMatch(/1 Dec/);
    expect(dayLabel(at(new Date(2025, 11, 1, 10)), now, "en-GB")).toMatch(/2025/);
  });

  it("groups a member's consecutive messages, splits on a day, a gap over 5 minutes, or an event", () => {
    const ev = { key: "pay:s", atSec: today + 130, actor: BEN, text: "added money", vote: undefined, kind: "money" as const };
    const items = buildRoom({
      messages: [text(1, ANA, yesterday), text(2, ANA, today), text(3, ANA, today + 60), text(4, ANA, today + 120), text(5, ANA, today + 200), text(6, ANA, today + 900)],
      pending: [],
      events: [ev],
      me: undefined,
      unreadAfterId: undefined,
      now,
    });
    expect(kinds(items)).toEqual(["day:Yesterday", "msg:FL", "day:Today", "msg:F", "msg:", "msg:L", "event", "msg:FL", "msg:FL"]);
  });

  it("puts the unread divider before the first unseen message from someone else, never before my own", () => {
    const items = buildRoom({ messages: [text(1, ANA, today), text(2, BEN, today + 1), text(3, ANA, today + 2)], pending: [], events: [], me: BEN, unreadAfterId: 1, now });
    expect(kinds(items)).toEqual(["day:Today", "msg:FL", "msg:FL", "unread", "msg:FL"]);
    expect(kinds(buildRoom({ messages: [text(1, ANA, today)], pending: [], events: [], me: BEN, unreadAfterId: undefined, now }))).not.toContain("unread");
  });

  it("shows my messages being sent (or failed) last, as mine", () => {
    const items = buildRoom({ messages: [text(1, ANA, today)], pending: [{ localId: "a", text: "hey", atSec: today + 5, state: "failed" }], events: [], me: BEN, unreadAfterId: undefined, now });
    expect(items.at(-1)).toMatchObject({ kind: "msg", mine: true, state: "failed", text: "hey" });
  });

  it("name changes appear as their own line", () => {
    const items = buildRoom({ messages: [{ kind: "name", id: 1, sender: ANA, atSec: today, name: "Ana" }], pending: [], events: [], me: undefined, unreadAfterId: undefined, now });
    expect(items[1]).toMatchObject({ kind: "name", name: "Ana", sender: ANA });
  });

  it("gives each member a steady avatar colour and initial", () => {
    expect(avatarColor(ANA)).toBe(avatarColor(ANA));
    expect(AVATAR_COLORS).toContain(avatarColor(ANA));
    expect(new Set([ANA, BEN, DAMI].map(avatarColor)).size).toBeGreaterThan(1);
    expect(avatarInitial("ana", ANA)).toBe("A");
    expect(avatarInitial("🌱 dami", DAMI)).toBe("D");
    expect(avatarInitial("Fkpd…w3f3", ANA)).toBe("F");
  });
});
