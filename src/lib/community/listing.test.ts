// The /community page: only a club member's fresh signature lists or unlists a club, and the
// page's rows have no holdings figure at all; missing chain facts show "—".
import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { verifyWalletSignature } from "./verify";
import { ACTIVE_LINE, activeDaysIn7, activeRanking, knownClubs, liveCounts, activityFeed, checkListing, clubRows, clubThemes, listingMessage, type ChainFacts, type ListingRequest } from "./listing";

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
  const base = { action: "list" as const, multisig: MULTISIG, name: "Lagos Five", theme: "xstocks-ecosystem", issuedAtSec: NOW, ...over };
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
    { multisig: "A", name: "Lagos Five", theme: "xstocks-ecosystem", listedAtSec: NOW - 100 },
    { multisig: "B", name: "Accra Bulls", theme: "solana-ecosystem", listedAtSec: NOW - 10 },
  ];
  const facts = new Map<string, ChainFacts>([["A", { members: 3, votes: 7, createdAtSec: NOW - 3 * 86_400, lastActiveSec: NOW - 120, activeDays7: 2, buysCompleted: 1, demo: true }]]);

  it("never carries a holdings figure: holdings are always Private", () => {
    const rows = clubRows(listed, facts, NOW);
    for (const r of rows) {
      expect(Object.keys(r).sort()).toEqual(["age", "demo", "holdings", "members", "multisig", "name", "theme", "votes"]);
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
  it("the activity feed has a club name and a time only", () => {
    const feed = activityFeed(listed, new Map([["A", [NOW - 120, NOW - 7200]], ["B", [NOW - 30]]]), NOW);
    expect(feed).toEqual([
      { name: "Accra Bulls", when: "just now", demo: false },
      { name: "Lagos Five", when: "2 min ago", demo: false },
      { name: "Lagos Five", when: "2 h ago", demo: false },
    ]);
  });
  it("labels a club a demo only when the chain says its members include Sirri's operator", () => {
    const rows = clubRows(listed, facts, NOW);
    expect(rows.find((r) => r.multisig === "A")?.demo).toBe(true);
    expect(rows.find((r) => r.multisig === "B")?.demo).toBe(false); // unread: not a demo
    const feed = activityFeed(listed, new Map([["A", [NOW - 120]]]), NOW, 12, facts);
    expect(feed).toEqual([{ name: "Lagos Five", when: "2 min ago", demo: true }]);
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
  const club = (multisig: string, name: string) => ({ multisig, name, theme: "solana-ecosystem", listedAtSec: NOW });
  const fact = (members: number | null, buysCompleted: number | null, activeDays7: number | null, ageDays: number | null): ChainFacts => ({
    members,
    votes: 4,
    createdAtSec: ageDays === null ? null : NOW - ageDays * DAY,
    lastActiveSec: NOW,
    activeDays7,
    buysCompleted,
    demo: false,
  });

  it("15: ranks by members, then buys completed, then active days, then age (older first); unknown last", () => {
    const listed = [club("A", "Small"), club("B", "Busy"), club("C", "Quiet"), club("D", "Old"), club("E", "Unread"), club("F", "Young")];
    const facts = new Map<string, ChainFacts>([
      ["A", fact(2, 9, 7, 30)],
      ["B", fact(5, 3, 4, 10)],
      ["C", fact(5, 3, 1, 10)],
      ["D", fact(5, 3, 1, 40)],
      ["F", fact(5, 4, 0, 1)],
    ]);
    const rows = activeRanking(listed, facts, NOW);
    expect(rows.map((r) => r.name)).toEqual(["Young", "Busy", "Old", "Quiet", "Small", "Unread"]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows[1]).toMatchObject({ members: "5", buys: "3", activeDays: "4 of 7", age: "10 days" });
    expect(rows[5]).toMatchObject({ members: "—", buys: "—", activeDays: "—", age: "—" });
  });

  it("15: listed clubs only, and never performance or holdings", () => {
    const rows = activeRanking([club("A", "Lagos Five")], new Map([["A", fact(3, 2, 5, 9)]]), NOW);
    expect(rows).toHaveLength(1);
    for (const r of rows) expect(Object.keys(r).sort()).toEqual(["activeDays", "age", "buys", "demo", "members", "multisig", "name", "rank", "theme"]);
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
  const f = (members: number | null, createdAtSec: number | null): ChainFacts => ({ members, votes: 1, createdAtSec, lastActiveSec: null, activeDays7: null, buysCompleted: null, demo: null });
  const listed = [{ multisig: "A", name: "A", theme: "t", listedAtSec: 0 }];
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

  it("16: no clubs known means real zeros", () => {
    expect(liveCounts([], [], new Map(), new Map(), NOW)).toEqual({ clubsThisWeek: 0, privateBuysToday: 0, membersJoined: 0, clubsSeen: 0 });
  });
});
