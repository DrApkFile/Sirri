// The /community page: only a club member's fresh signature lists or unlists a club, and the
// page's rows have no holdings figure at all; missing chain facts show "—".
import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { verifyWalletSignature } from "./verify";
import { activityFeed, checkListing, clubRows, clubThemes, listingMessage, type ListingRequest } from "./listing";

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
  const facts = new Map([["A", { members: 3, votes: 7, createdAtSec: NOW - 3 * 86_400, lastActiveSec: NOW - 120 }]]);

  it("never carries a holdings figure: holdings are always Private", () => {
    const rows = clubRows(listed, facts, NOW);
    for (const r of rows) {
      expect(Object.keys(r).sort()).toEqual(["age", "holdings", "members", "multisig", "name", "theme", "votes"]);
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
      { name: "Accra Bulls", when: "just now" },
      { name: "Lagos Five", when: "2 min ago" },
      { name: "Lagos Five", when: "2 h ago" },
    ]);
  });
  it("counts listed clubs per theme", () => {
    expect(clubThemes([...listed, { ...listed[0]!, multisig: "C" }])).toEqual([
      { theme: "xstocks-ecosystem", clubs: 2 },
      { theme: "solana-ecosystem", clubs: 1 },
    ]);
  });
});
