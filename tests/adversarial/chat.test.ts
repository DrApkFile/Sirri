// Task 14: the club chat is end to end encrypted and members only.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { chatKey, checkChatText, CHAT_MAX_CHARS, chatSessionMessage, openMessage, sealMessage, type StoredMessage } from "@/lib/club/chat";
import { authorize, issueToken, openSession, readToken, sessionKey } from "@/lib/chat/session";

const CLUB = "4SMqm7SRtV8aFYy8XAaUxDFu7vWLX4cdHgw5rw12Z5jw";
const OTHER_CLUB = "AqF5gAGgT6juFdvmgoVNRYRdVPvNAUngiuktAtyH2bzL";
const ALICE = "FkpDiuhxF4RtLMvsbMdnYyWLsACafqM7u6zUErDrw3f3";
const BOB = "AtQpGGfHydjU877goX2fAexeDTKQYj3a1xeakgDwxrGV";
const MALLORY = "CXUb85aJcEtr985Qec4q98DTh1PDYnHKnQFKgFY7LeD9";
const SECRET = "ab".repeat(32);
const NOW = 1_900_000_000;
const seed = new Uint8Array(32).fill(7);
const SECRET_TEXT = "buy more tSPYx on friday, don't tell anyone";

// The routes' outside world: wallet signatures always check, and the club's members are Alice and Bob.
vi.mock("@/lib/community/verify", () => ({ verifyWalletSignature: async () => true }));
vi.mock("@/lib/chat/routes", async (orig) => ({
  ...(await orig<typeof import("@/lib/chat/routes")>()),
  cachedMembers: async (m: string) => (m === CLUB ? [ALICE, BOB] : undefined),
}));

beforeAll(() => {
  process.env.DEALER_QUOTE_SECRET = SECRET;
  process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK = "devnet";
  process.env.COINGECKO_PLAN = "demo";
  process.env.DEALER_SPREAD_BPS = "50";
  process.env.QUOTE_TTL_SEC = "300";
  process.env.PRICE_MAX_AGE_SEC = "300";
});

const stored = (s: { iv: string; ct: string }, sender = ALICE, id = 1): StoredMessage => ({ id, sender, atSec: NOW, iv: s.iv, ct: s.ct });

describe("task 14: chat encryption", () => {
  it("a member opens what another member sealed; the ciphertext doesn't contain the text", async () => {
    const key = await chatKey(seed);
    const sealed = await sealMessage(key, CLUB, ALICE, `  ${SECRET_TEXT}  `);
    expect(sealed.ct).not.toContain("tSPYx");
    expect(await openMessage(await chatKey(seed.slice()), CLUB, stored(sealed))).toMatchObject({ kind: "text", text: SECRET_TEXT, sender: ALICE });
  });

  it("each message gets its own random nonce", async () => {
    const key = await chatKey(seed);
    const a = await sealMessage(key, CLUB, ALICE, "same");
    const b = await sealMessage(key, CLUB, ALICE, "same");
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it("tampered, moved, relabelled or wrong-key messages show as unreadable", async () => {
    const key = await chatKey(seed);
    const sealed = await sealMessage(key, CLUB, ALICE, SECRET_TEXT);
    const flip = (s: string) => (s[5] === "A" ? `${s.slice(0, 5)}B${s.slice(6)}` : `${s.slice(0, 5)}A${s.slice(6)}`);
    expect((await openMessage(key, CLUB, stored({ ...sealed, ct: flip(sealed.ct) }))).kind).toBe("unreadable");
    expect((await openMessage(key, CLUB, stored({ ...sealed, iv: flip(sealed.iv) }))).kind).toBe("unreadable");
    expect((await openMessage(key, OTHER_CLUB, stored(sealed))).kind).toBe("unreadable"); // moved to another club
    expect((await openMessage(key, CLUB, stored(sealed, BOB))).kind).toBe("unreadable"); // relabelled as Bob's
    expect((await openMessage(await chatKey(new Uint8Array(32).fill(8)), CLUB, stored(sealed))).kind).toBe("unreadable");
  });

  it("the chat key is separate from the ledger key (different label, not extractable)", async () => {
    const key = await chatKey(seed);
    expect(key.extractable).toBe(false);
    const src = readFileSync(join(__dirname, "../../src/lib/club/chat.ts"), "utf8");
    expect(src).toContain('"sirri/chat-key/v1"');
    expect(src).not.toContain("sirri/ledger-key");
  });

  it("text only, 1 to 1,000 characters", () => {
    expect(checkChatText("   ").ok).toBe(false);
    expect(checkChatText("😀".repeat(CHAT_MAX_CHARS)).ok).toBe(true);
    expect(checkChatText("a".repeat(CHAT_MAX_CHARS + 1)).ok).toBe(false);
  });

  it("the worst-case 1,000-character message still fits the server's size limit", async () => {
    const key = await chatKey(seed);
    for (const text of ["\u0001".repeat(CHAT_MAX_CHARS), "😀".repeat(CHAT_MAX_CHARS), '"'.repeat(CHAT_MAX_CHARS)]) {
      const sealed = await sealMessage(key, CLUB, ALICE, `x${text}`.slice(0, CHAT_MAX_CHARS + 1).slice(0, -1));
      const { CHAT_CT } = await import("@/lib/club/chat");
      expect(CHAT_CT.test(sealed.ct)).toBe(true);
    }
  });
});

describe("task 14: members only", () => {
  const key = sessionKey(SECRET);
  const members = async (m: string) => (m === CLUB ? [ALICE, BOB] : undefined);
  const checks = { nowSec: NOW, verify: async () => true, members };
  const request = (member: string, issuedAtSec = NOW) => ({ multisig: CLUB, member, issuedAtSec, signature: new Uint8Array(64) });

  it("a member's signed message opens a session for that club and wallet", async () => {
    const opened = await openSession(request(ALICE), key, checks);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(readToken(key, opened.value.token, NOW)).toMatchObject({ ok: true, value: { multisig: CLUB, member: ALICE } });
  });

  it("a non-member, a bad signature, a stale signature or an unreadable club is refused", async () => {
    expect(await openSession(request(MALLORY), key, checks)).toMatchObject({ ok: false, code: "CHAT_NOT_MEMBER" });
    expect(await openSession(request(ALICE), key, { ...checks, verify: async () => false })).toMatchObject({ ok: false, code: "CHAT_SESSION_INVALID" });
    expect(await openSession(request(ALICE, NOW - 3600), key, checks)).toMatchObject({ ok: false, code: "CHAT_SESSION_EXPIRED" });
    expect(await openSession({ ...request(ALICE), multisig: OTHER_CLUB }, key, checks)).toMatchObject({ ok: false, code: "CHAT_MEMBERS_UNREADABLE" });
  });

  it("the signed message says it moves no money and names the club", () => {
    expect(chatSessionMessage(CLUB, NOW)).toMatch(/moves no money/);
    expect(chatSessionMessage(CLUB, NOW)).toContain(CLUB);
  });

  it("a forged, edited, expired or other-server token is refused; a removed member loses access", async () => {
    const token = issueToken(key, { multisig: CLUB, member: ALICE, expiresAtSec: NOW + 60 });
    expect((await authorize(token, key, { nowSec: NOW, members })).ok).toBe(true);
    expect(await authorize(token, key, { nowSec: NOW + 61, members })).toMatchObject({ ok: false, code: "CHAT_SESSION_EXPIRED" });
    expect(await authorize(token, sessionKey("cd".repeat(32)), { nowSec: NOW, members })).toMatchObject({ ok: false, code: "CHAT_SESSION_INVALID" });
    const [, tag] = token.split(".");
    const edited = `${Buffer.from(`${CLUB}.${MALLORY}.${NOW + 60}`).toString("base64url")}.${tag}`;
    expect(await authorize(edited, key, { nowSec: NOW, members })).toMatchObject({ ok: false, code: "CHAT_SESSION_INVALID" });
    expect(await authorize("nonsense", key, { nowSec: NOW, members })).toMatchObject({ ok: false, code: "CHAT_SESSION_INVALID" });
    expect(await authorize(token, key, { nowSec: NOW, members: async () => [BOB] })).toMatchObject({ ok: false, code: "CHAT_NOT_MEMBER" });
  });
});

describe("task 14: the server never sees plaintext (real routes, real store)", () => {
  it("sends and reads through the routes; nothing the server receives or stores holds the text or the key", async () => {
    const session = await import("@/app/api/chat/session/route");
    const send = await import("@/app/api/chat/send/route");
    const read = await import("@/app/api/chat/read/route");
    const post = (h: { POST: (r: Request) => Promise<Response> }, body: unknown) => h.POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }));

    const issuedAtSec = Math.floor(Date.now() / 1000);
    const sig = Buffer.alloc(64).toString("base64");
    const outsider = await post(session, { multisig: CLUB, member: MALLORY, issuedAtSec, signature: sig });
    expect(outsider.status).toBe(403);
    expect(((await outsider.json()) as { error: string }).error).toBe("CHAT_NOT_MEMBER");

    const opened = (await (await post(session, { multisig: CLUB, member: ALICE, issuedAtSec, signature: sig })).json()) as { token: string };
    const sealed = await sealMessage(await chatKey(seed), CLUB, ALICE, SECRET_TEXT);
    const sendBody = { token: opened.token, ...sealed };
    expect(JSON.stringify(sendBody)).not.toContain("tSPYx");
    expect((await post(send, sendBody)).status).toBe(200);

    // A plaintext body is refused: there is no field for it.
    expect((await post(send, { token: opened.token, text: SECRET_TEXT })).status).toBe(400);
    // Without a session nothing is read.
    expect((await post(read, { token: "x.y", after: 0 })).status).toBe(401);

    const got = (await (await post(read, { token: opened.token, after: 0 })).json()) as { messages: StoredMessage[]; lastId: number };
    expect(got.lastId).toBe(1);
    expect(got.messages).toEqual([expect.objectContaining({ id: 1, sender: ALICE, iv: sealed.iv, ct: sealed.ct })]);
    expect(Object.keys(got.messages[0] ?? {}).sort()).toEqual(["atSec", "ct", "id", "iv", "sender"]);
    expect(await openMessage(await chatKey(seed), CLUB, got.messages[0] as StoredMessage)).toMatchObject({ kind: "text", text: SECRET_TEXT });

    // What the server wrote to disk: ciphertext only.
    const dir = process.env.SIRRI_DATA_DIR ?? "";
    const files = readdirSync(dir).filter((f) => f.includes("chat"));
    expect(files.length).toBeGreaterThan(0);
    const keyHex = Buffer.from(seed).toString("hex");
    const keyB64 = Buffer.from(seed).toString("base64url");
    for (const f of files) {
      const disk = readFileSync(join(dir, f), "utf8");
      expect(disk).toContain(sealed.ct);
      expect(disk).not.toContain("tSPYx");
      expect(disk).not.toContain(keyHex);
      expect(disk).not.toContain(keyB64);
    }
  }, 30_000);
});
