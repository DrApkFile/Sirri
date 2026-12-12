// Club profiles and activity badges: a description and "open to join" are signed with the
// listing; a plain listing signs the same text as before; badges come only from public facts.
import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { createPrivateKey, sign } from "node:crypto";
import { verifyWalletSignature } from "./verify";
import { badgesFor, checkListing, clubRows, listingMessage, type ChainFacts, type ListingRequest } from "./listing";

const NOW = 1_796_000_000;
const MULTISIG = Keypair.generate().publicKey.toBase58();
const key = Keypair.generate();

function signWith(message: Uint8Array): Uint8Array {
  const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");
  const k = createPrivateKey({ key: { kty: "OKP", crv: "Ed25519", d: b64u(key.secretKey.slice(0, 32)), x: b64u(key.publicKey.toBytes()) }, format: "jwk" });
  return new Uint8Array(sign(null, message, k));
}
function signed(over: Partial<ListingRequest> = {}): ListingRequest {
  const base = { action: "list" as const, multisig: MULTISIG, name: "Lagos Five", theme: "xstocks-ecosystem", about: "", open: false, issuedAtSec: NOW, ...over };
  return { ...base, member: key.publicKey.toBase58(), signature: signWith(new TextEncoder().encode(listingMessage(base))) };
}
const checks = { nowSec: NOW, verify: verifyWalletSignature, members: async () => [key.publicKey.toBase58()] };

const facts = (over: Partial<ChainFacts> = {}): ChainFacts => ({ members: 2, votes: 1, createdAtSec: NOW - 86_400, lastActiveSec: NOW - 7200, activeDays7: 1, buysCompleted: 0, example: false, ...over });

describe("club profiles", () => {
  it("a plain listing signs exactly the text it signed before profiles existed", () => {
    expect(listingMessage({ action: "list", multisig: "M", name: "N", theme: "t", about: "", open: false, issuedAtSec: 1 })).toBe(
      "Sirri: list my club on the community page.\nOnly its name, theme and public facts are shown, never what it owns.\nClub: M\nName: N\nTheme: t\nAt: 1",
    );
  });
  it("the description and joining are part of what the wallet signs", async () => {
    const r = signed({ about: "Five friends buying US stocks", open: true });
    expect((await checkListing(r, checks)).ok).toBe(true);
    expect(await checkListing({ ...r, about: "Something else" }, checks)).toMatchObject({ ok: false, code: "LISTING_UNSIGNED" });
    expect(await checkListing({ ...r, open: false }, checks)).toMatchObject({ ok: false, code: "LISTING_UNSIGNED" });
  });
  it("refuses a description that is too long, padded or on two lines", async () => {
    expect(await checkListing(signed({ about: "x".repeat(141) }), checks)).toMatchObject({ ok: false, code: "LISTING_INVALID" });
    expect(await checkListing(signed({ about: " hi" }), checks)).toMatchObject({ ok: false, code: "LISTING_INVALID" });
    expect(await checkListing(signed({ about: "a\nb" }), checks)).toMatchObject({ ok: false, code: "LISTING_INVALID" });
  });
  it("rows carry the description, joining, last activity and badges", () => {
    const rows = clubRows([{ multisig: "A", name: "A", theme: "t", listedAtSec: 0, about: "Hi", open: true }], new Map([["A", facts({ buysCompleted: 1 })]]), NOW);
    expect(rows[0]).toMatchObject({ about: "Hi", open: true, lastActive: "Last active 2 h ago", holdings: "Private" });
    expect(rows[0]?.badges.map((b) => b.id)).toEqual(["buys-1"]);
  });
});

describe("activity badges", () => {
  it("come only from public facts, highest buy badge only", () => {
    expect(badgesFor(facts({ buysCompleted: 12, members: 6, activeDays7: 5, createdAtSec: NOW - 40 * 86_400 }), NOW).map((b) => b.id)).toEqual(["buys-10", "members-5", "busy-week", "month-old"]);
    expect(badgesFor(facts({ buysCompleted: 5 }), NOW).map((b) => b.id)).toEqual(["buys-5"]);
  });
  it("unread facts earn nothing", () => {
    expect(badgesFor(undefined, NOW)).toEqual([]);
    expect(badgesFor(facts({ buysCompleted: null, members: null, activeDays7: null, createdAtSec: null }), NOW)).toEqual([]);
  });
});
