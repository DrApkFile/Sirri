// Chat attachments (D19): sealed in the browser with the chat key, bound to the club and the
// uploader; the type comes from the bytes; the server keeps only ciphertext, per club.
import { describe, expect, it } from "vitest";
import { chatKey, openMessage, sealMessage } from "@/lib/club/chat";
import { checkFile, cleanFileName, FILE_MAX_BYTES, FileRef, openFile, sealFile, sniffKind } from "@/lib/club/chatFile";

const CLUB = "8djZX8ZXDm2pSM7QUSdLtcYt5osRuhk4zRc78sYRV9SB";
const OTHER = "5KwwxCwdBdPj6UsgidCwVZTTUApZ2qpDNDqb9yNyG6up";
const ME = "3ZwLHTyJMRqofCStf2N21xx8hdJeg7MSPs5jPXwRqwBE";
const seed = new Uint8Array(32).fill(7);

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array<number>(200).fill(1)]);
const pdf = new TextEncoder().encode("%PDF-1.7\nsecret quarterly numbers\n%%EOF");

describe("chat attachments", () => {
  it("knows pictures and PDFs by their bytes, and refuses anything else", () => {
    expect(sniffKind(png)).toBe("image/png");
    expect(sniffKind(pdf)).toBe("application/pdf");
    expect(sniffKind(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeUndefined();
    expect(sniffKind(new TextEncoder().encode("<html><script>"))).toBeUndefined();
    expect(checkFile(new Uint8Array(FILE_MAX_BYTES + 1).fill(0xff))).toEqual({ ok: false, why: "too-big" });
    expect(checkFile(new Uint8Array(0))).toEqual({ ok: false, why: "empty" });
  });
  it("seals in the browser: the ciphertext doesn't hold the file, and it opens with the chat key", async () => {
    const key = await chatKey(seed);
    const sealed = await sealFile(key, CLUB, ME, pdf);
    expect(Buffer.from(sealed.ct, "base64url").toString("latin1")).not.toContain("secret quarterly");
    expect(await openFile(key, CLUB, ME, sealed, "application/pdf")).toEqual(pdf);
  });
  it("doesn't open for another club, another uploader, another key or another declared type", async () => {
    const key = await chatKey(seed);
    const sealed = await sealFile(key, CLUB, ME, png);
    expect(await openFile(key, OTHER, ME, sealed, "image/png")).toBeUndefined();
    expect(await openFile(key, CLUB, OTHER, sealed, "image/png")).toBeUndefined();
    expect(await openFile(await chatKey(new Uint8Array(32).fill(8)), CLUB, ME, sealed, "image/png")).toBeUndefined();
    expect(await openFile(key, CLUB, ME, sealed, "application/pdf")).toBeUndefined();
  });
  it("the message's file name, type and size are inside the sealed message", async () => {
    const key = await chatKey(seed);
    const file = FileRef.parse({ t: "file", id: "a".repeat(32), name: "Q4 plan.pdf", kind: "application/pdf", size: pdf.length });
    const sealed = await sealMessage(key, CLUB, ME, "Our plan", { file });
    expect(Buffer.from(sealed.ct, "base64url").toString("latin1")).not.toContain("Q4 plan");
    const opened = await openMessage(key, CLUB, { id: 1, sender: ME, atSec: 1, ...sealed });
    expect(opened).toMatchObject({ kind: "text", text: "Our plan", file });
  });
  it("refuses a file reference with a path, a bad id or an unknown type", () => {
    expect(FileRef.safeParse({ t: "file", id: "a".repeat(32), name: "../x.pdf", kind: "application/pdf", size: 1 }).success).toBe(false);
    expect(FileRef.safeParse({ t: "file", id: "not-hex", name: "x.pdf", kind: "application/pdf", size: 1 }).success).toBe(false);
    expect(FileRef.safeParse({ t: "file", id: "a".repeat(32), name: "x.svg", kind: "image/svg+xml", size: 1 }).success).toBe(false);
    expect(cleanFileName("C:\\Users\\me\\photo.png")).toBe("photo.png");
    expect(cleanFileName("\u0000")).toBe("file");
  });
});
