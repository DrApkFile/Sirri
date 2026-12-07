// A10: the club key never leaves the browser. It lives only in the #fragment, and
// apiFetch refuses any request whose URL or body contains it in any common encoding.
import { describe, expect, it, vi } from "vitest";
import { assertNoClubKey, inviteUrl, parseInvite, toBase64Url } from "@/lib/club/invite";
import { apiFetch } from "@/lib/club/apiFetch";

const MULTISIG = "7YttLkHDoNj9wyDur5pM1ejNaAvT9X4eqaYcHQqtj2G5";
const seed = Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256);

describe("A10 club key never leaves the browser", () => {
  it("A10: the invite link carries the key only after #", () => {
    const url = new URL(inviteUrl("https://sirri.example", { multisig: MULTISIG, seed, name: "Lagos Five", theme: "xstocks" }));
    expect(url.pathname).toBe(`/join/${MULTISIG}`);
    expect(url.search).toBe("");
    expect(url.hash).toContain(toBase64Url(seed));
    expect(url.pathname + url.search).not.toContain(toBase64Url(seed));
  });

  it("round-trips through the join page parser", () => {
    const url = new URL(inviteUrl("https://sirri.example", { multisig: MULTISIG, seed, name: "Lagos Five", theme: "xstocks" }));
    const r = parseInvite(MULTISIG, url.hash);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Array.from(r.value.seed)).toEqual(Array.from(seed));
      expect(r.value.name).toBe("Lagos Five");
    }
  });

  it.each([
    ["base64url", toBase64Url(seed)],
    ["base64", btoa(String.fromCharCode(...seed))],
    ["hex", Array.from(seed, (b) => b.toString(16).padStart(2, "0")).join("")],
    ["json array", JSON.stringify(Array.from(seed))],
  ])("A10: refuses a body containing the key as %s", (_name, form) => {
    expect(() => assertNoClubKey(JSON.stringify({ note: form }), seed)).toThrow(/club key/);
  });

  it("A10: apiFetch never calls the network when the key is in the body or URL", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(apiFetch("/api/dealer/quote", { method: "POST", json: { seed: Array.from(seed) } }, [seed], fetchImpl)).rejects.toThrow(/club key/);
    await expect(apiFetch(`/api/x?k=${toBase64Url(seed)}`, { method: "GET" }, [seed], fetchImpl)).rejects.toThrow(/club key/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("apiFetch sends ordinary club requests", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}"));
    await apiFetch("/api/dealer/quote", { method: "POST", json: { club: MULTISIG, usd: "2" } }, [seed], fetchImpl);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("refuses damaged invite links", () => {
    expect(parseInvite(MULTISIG, "#k=short")).toMatchObject({ ok: false, code: "INVITE_MALFORMED" });
    expect(parseInvite("not-an-address", `#k=${toBase64Url(seed)}`)).toMatchObject({ ok: false, code: "INVITE_MALFORMED" });
    expect(parseInvite(MULTISIG, "")).toMatchObject({ ok: false, code: "INVITE_MALFORMED" });
  });
});
