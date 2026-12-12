// The /community page: only a club member's fresh signature lists or unlists a club, and the
// page's rows have no holdings figure at all; missing chain facts show "—".
import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { verifyWalletSignature } from "./verify";
import { ACTIVE_LINE, activeDaysIn7, activeRanking, knownClubs, liveCounts, activityFeed, checkListing, clubRows, exampleRows, clubThemes, listingMessage, type ChainFacts, type ListingRequest } from "./listing";

const NOW = 1_796_000_000;
const MULTISIG = Keypair.generate().publicKey.toBase58();
const memberKey = Keypair.generate();
const outsider = Keypair.generate();
const MEMBER = memberKey.publicKey.toBase58();

function signWith(by: Keypair, message: Uint8Array): Uint8Array {
  const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
  const key = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d: b64u(by.secretKey.slice(0, 32)), x: b64u(by.publicKey.toBytes()) }, format: "jwk" });
  return new Uint8Array(sign(null, message, key));
}

function signed(by: Keypair, over: Partial<ListingRequest> = {}): ListingRequest {
  const base = { action: "list" as const, multisig: MULTISIG, name: "Lagos Five", theme: "xstocks-ecosystem", about: "", open: false, issuedAtSec: NOW, ...over };
  const message = new TextEncoder().encode(listingMessage(base));
  return { ...base, member: by.publicKey.toBase58(), signature: signWith(by, message), ...over };
}

const checks = {
  nowSec: NOW,
  verify: verifyWalletSignature,
  members: async (m: string) => (m === MULTISIG ? [MEMBER] : undefined),
};

describe("/community listing", () => {
  it("lists a club signed by one of its members", async () => {
    expect((await checkListing(signed(memberKey), checks)).ok).toBe(true);
  });
  it("refuses a listing signed by a wallet that isn't a member", async () => {
    expect(await checkListing(signed(outsider), checks)).toMatchObject({ ok: false, code: "LISTING_NOT_MEMBER" });
  });
  it("refuses an unsigned listing, or one whose name was changed after signing", async () => {
    expect(await checkListing({ ...signed(memberKey), signature: new Uint8Array(64) }, checks)).toMatchObject({ ok: false, code: "LISTING_UNSIGNED" });
    expect(await checkListing({ ...signed(memberKey), name: "Other name" }, checks)).toMatchObject({ ok: false, code: "LISTING_UNSIGNED" });
  });
  it("refuses a member's claim to someone else's club (another multisig)", async () => {
    const other = Keypair.generate().publicKey.toBase58();
    expect(await checkListing(signed(memberKey, { multisig: other }), checks)).toMatchObject({ ok: false, code: "LISTING_UNREADABLE" });
  });
  it("refuses an old signature", async () => {
    expect(await checkListing(signed(memberKey, { issuedAtSec: NOW - 601 }), checks)).toMatchObject({ ok: false, code: "LISTING_STALE" });
  });
  it("refuses a name with control characters or padding", async () => {
    expect(await checkListing(signed(memberKey, { name: "A\nB" }), checks)).toMatchObject({ ok: false, code: "LISTING_INVALID" });
    expect(await checkListing(signed(memberKey, { name: " A" }), checks)).toMatchObject({ ok: false, code: "LISTING_INVALID" });
  });
  it("unlisting is its own message, so a listing signature can't unlist", async () => {
    const list = signed(memberKey);
    expect(await checkListing({ ...list, action: "unlist", name: "", theme: "" }, checks)).toMatchObject({ ok: false, code: "LISTING_UNSIGNED" });
    expect((await checkListing(signed(memberKey, { action: "unlist", name: "", theme: "" }), checks)).ok).toBe(true);
  });
});

describe("/community page rows", () => {
  const listed = [
    { multisig: "A", name: "Lagos Five", theme: "xstocks-ecosystem", listedAtSec: NOW - 100, about: "", open: false },
    { multisig: "B", name: "Accra Bulls", theme: "solana-ecosystem", listedAtSec: NOW - 10, about: "", open: false },
  ];
  const facts = new Map<string, ChainFacts>([["A", { members: 3, votes: 7, createdAtSec: NOW - 3 * 86_400, lastActiveSec: NOW - 120, activeDays7: 2, buysCompleted: 1, example: false }]]);

  it("never carries a holdings figure: holdings are always Private", () => {
    const rows = clubRows(listed, facts, NOW);
    for (const r of rows) {
      expect(Object.keys(r).sort()).toEqual(["about", "age", "badges", "holdings", "lastActive", "members", "multisig", "name", "open", "theme", "votes"]);
      expect(r.holdings).toBe("Private");
    }
    expect(JSON.stringify(rows)).not.toMatch(/\$|usd|value|nav|units|amount|return/i);
  });
  it("newest listing first; missing chain facts show —", () => {
    const rows = clubRows(listed, facts, NOW);
    expect(rows.map((r) => r.name)).toEqual(["Accra Bulls", "Lagos Five"]);
    expect(rows[0]).toMatchObject({ members: "—", age: "—", votes: "—" });
    expect(rows[1]).toMatchObject({ members: "3", age: "3 days", votes: "7" });
  });
  const at = (lastActiveSec: number | null, example: boolean | null = false): ChainFacts => ({ members: 2, votes: 1, createdAtSec: NOW - 86_400, lastActiveSec, activeDays7: 1, buysCompleted: 0, example });

  it("the activity feed has one line per club saying when it was last active, newest first", () => {
    const feed = activityFeed(listed, new Map([["A", at(NOW - 7200)], ["B", at(NOW - 30)]]), NOW);
    expect(feed).toEqual([
      { multisig: "B", name: "Accra Bulls", text: "Active just now", example: false },
      { multisig: "A", name: "Lagos Five", text: "Last active 2 h ago", example: false },
    ]);
  });
  it("never repeats a bare club name, even when a club is listed twice", () => {
    const feed = activityFeed([...listed, listed[0]!, listed[0]!], new Map([["A", at(NOW - 3 * 3600)], ["B", at(NOW - 3 * 3600)]]), NOW);
    expect(feed.map((f) => f.multisig)).toEqual(["A", "B"]);
    for (const f of feed) expect(f.text).toBe("Last active 3 h ago");
  });
  it("never shows a nameless row: a blank name becomes the club's short address, and a club with no readable time is left out", () => {
    const blank = { multisig: "5KwwxCwdBdPj6UsgidCwVZTTUApZ2qpDNDqb9yNyG6up", name: "  ", theme: "t", listedAtSec: NOW, about: "", open: false };
    const feed = activityFeed([blank, ...listed], new Map([[blank.multisig, at(NOW - 60)], ["A", at(null)]]), NOW);
    expect(feed).toEqual([{ multisig: blank.multisig, name: "Club 5Kww…G6up", text: "Last active 1 min ago", example: false }]);
    for (const f of feed) {
      expect(f.name.trim()).not.toBe("");
      expect(f.text.trim()).not.toBe("");
    }
  });
  it("marks a club as an example only when the chain says Sirri's operator created it", () => {
    const facts = new Map([["A", at(NOW - 60, true)], ["B", at(NOW - 120, null)]]);
    expect(activityFeed(listed, facts, NOW).map((f) => [f.multisig, f.example])).toEqual([
      ["A", true],
      ["B", false], // unread creator: not called an example
    ]);
  });
  it("puts example clubs in their own list, apart from the listed clubs", () => {
    const facts = new Map([["A", at(NOW, true)], ["B", at(NOW, null)]]);
    expect(exampleRows(listed, facts, NOW).map((r) => r.multisig)).toEqual(["A"]);
    expect(clubRows(listed, facts, NOW).map((r) => r.multisig)).toEqual(["B"]);
  });
  it("counts listed clubs per theme", () => {
    expect(clubThemes([...listed, { ...listed[0]!, multisig: "C" }])).toEqual([
      { theme: "xstocks-ecosystem", clubs: 2 },
      { theme: "solana-ecosystem", clubs: 1 },
    ]);
  });
});

describe("task 15: most active clubs", () => {
  const DAY = 86_400;
  const club = (multisig: string, name: string) => ({ multisig, name, theme: "solana-ecosystem", listedAtSec: NOW, about: "", open: false });
  const fact = (members: number | null, buysCompleted: number | null, activeDays7: number | null, ageDays: number | null): ChainFacts => ({
    members,
    votes: 4,
    createdAtSec: ageDays === null ? null : NOW - ageDays * DAY,
    lastActiveSec: NOW,
    activeDays7,
    buysCompleted,
    example: false,
  });

  it("15: ranks by members, then buys completed, then active days, then age (older first); unknown last", () => {
    const listed = [club("A", "Small"), club("B", "Busy"), club("C", "Quiet"), club("D", "Old"), club("E", "Unread"), club("F", "Young")];
    const facts = new Map<string, ChainFacts>([
      ["A", fact(2, 9, 7, 30)],
      ["B", fact(5, 3, 4, 10)],
      ["C", fact(5, 3, 1, 10)],
      ["D", fact(5, 3, 1, 40)],
      ["E", fact(null, null, null, null)],
      ["F", fact(5, 4, 0, 1)],
    ]);
    const rows = activeRanking(listed, facts, NOW);
    expect(rows.map((r) => r.name)).toEqual(["Young", "Busy", "Old", "Quiet", "Small", "Unread"]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows[1]).toMatchObject({ members: "5", buys: "3", activeDays: "4 of 7", age: "10 days" });
    expect(rows[5]).toMatchObject({ members: "—", buys: "—", activeDays: "—", age: "—" });
  });

  it("15: only clubs the chain says Sirri's operator did NOT create; example and unread-creator clubs never rank", () => {
    const listed = [club("A", "Real"), club("B", "Example"), club("C", "Creator unread"), club("D", "Facts unread")];
    const facts = new Map<string, ChainFacts>([
      ["A", fact(2, 1, 1, 3)],
      ["B", { ...fact(9, 9, 7, 30), example: true }],
      ["C", { ...fact(9, 9, 7, 30), example: null }],
    ]);
    expect(activeRanking(listed, facts, NOW).map((r) => r.name)).toEqual(["Real"]);
    expect(activeRanking([club("B", "Example")], facts, NOW)).toEqual([]); // the page shows its empty state
  });

  it("15: listed clubs only, and never performance or holdings", () => {
    const rows = activeRanking([club("A", "Lagos Five")], new Map([["A", fact(3, 2, 5, 9)]]), NOW);
    expect(rows).toHaveLength(1);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(["activeDays", "age", "buys", "members", "multisig", "name", "rank", "theme"]);
    expect(JSON.stringify(rows)).not.toMatch(/\$|usd|value|nav|units|amount|return|profit|gain|%/i);
    expect(ACTIVE_LINE).toBe("Clubs are private, so we rank activity, not returns.");
  });

  it("15: active days count distinct UTC days in the last 7 with any transaction", () => {
    const day0 = Math.floor(NOW / DAY) * DAY;
    expect(activeDaysIn7([day0 + 10, day0 + 20, day0 - DAY + 5, NOW - 8 * DAY], NOW)).toBe(2);
    expect(activeDaysIn7([], NOW)).toBe(0);
  });
});

describe("task 16: live counts, honestly", () => {
  const DAY = 86_400;
  const midnight = Math.floor(NOW / DAY) * DAY;
  const f = (members: number | null, createdAtSec: number | null): ChainFacts => ({ members, votes: 1, createdAtSec, lastActiveSec: null, activeDays7: null, buysCompleted: null, example: false });
  const listed = [{ multisig: "A", name: "A", theme: "t", listedAtSec: 0, about: "", open: false }];
  const priced = [
    { multisig: "B", transactionIndex: 2n, boundAtSec: midnight + 10 }, // today, executed
    { multisig: "B", transactionIndex: 3n, boundAtSec: midnight + 20 }, // today, not executed
    { multisig: "A", transactionIndex: 2n, boundAtSec: midnight - 10 }, // yesterday
  ];

  it("16: counts clubs formed this week, buys carried out today and members, over the clubs the server can see", () => {
    const known = knownClubs(listed, priced);
    expect(known).toEqual(["A", "B"]);
    const facts = new Map([["A", f(3, NOW - 30 * DAY)], ["B", f(2, NOW - 2 * DAY)]]);
    const executed = new Map([["A", new Set([2n])], ["B", new Set([2n])]]);
    expect(liveCounts(known, priced, facts, executed, NOW)).toEqual({ clubsThisWeek: 1, privateBuysToday: 1, membersJoined: 5, clubsSeen: 2 });
  });

  it("16: anything unreadable is — (null), never a guess or a zero", () => {
    const known = knownClubs(listed, priced);
    const facts = new Map([["A", f(null, null)], ["B", f(2, NOW)]]);
    const executed = new Map<string, Set<bigint> | null>([["A", new Set()], ["B", null]]);
    expect(liveCounts(known, priced, facts, executed, NOW)).toEqual({ clubsThisWeek: null, privateBuysToday: null, membersJoined: null, clubsSeen: 2 });
  });

  it("16: example clubs (created by Sirri's operator) are never counted, and an unread creator makes the counts —", () => {
    const known = knownClubs(listed, priced);
    const executed = new Map([["A", new Set([2n])], ["B", new Set([2n])]]);
    const exampleB = new Map([["A", f(3, NOW - 30 * DAY)], ["B", { ...f(2, NOW - 2 * DAY), example: true }]]);
    expect(liveCounts(known, priced, exampleB, executed, NOW)).toEqual({ clubsThisWeek: 0, privateBuysToday: 0, membersJoined: 3, clubsSeen: 1 });
    const unreadB = new Map([["A", f(3, NOW - 30 * DAY)], ["B", { ...f(2, NOW - 2 * DAY), example: null }]]);
    expect(liveCounts(known, priced, unreadB, executed, NOW)).toMatchObject({ clubsThisWeek: null, privateBuysToday: null, membersJoined: null });
  });

  it("16: no clubs known means real zeros", () => {
    expect(liveCounts([], [], new Map(), new Map(), NOW)).toEqual({ clubsThisWeek: 0, privateBuysToday: 0, membersJoined: 0, clubsSeen: 0 });
  });
});
