// D8: the ledger server only appends at the next position, so two members can't both mint
// units against the same state, and it refuses anything that isn't a sealed entry.
import { describe, expect, it } from "vitest";
import { ledgerStore } from "@/lib/ledger/store";

const ID = "a".repeat(43);
const sealed = { iv: "AAAAAAAAAAAAAAAA", ct: "ciphertext" };

describe("ledger store", () => {
  it("appends at the next position and refuses a second writer at the same one", async () => {
    expect(await ledgerStore.append(ID, 0, sealed)).toEqual({ ok: true, value: 0 });
    expect(await ledgerStore.append(ID, 0, sealed)).toMatchObject({ ok: false, code: "LEDGER_CONFLICT" });
    expect(await ledgerStore.append(ID, 2, sealed)).toMatchObject({ ok: false, code: "LEDGER_CONFLICT" });
    expect(await ledgerStore.read(ID)).toHaveLength(1);
  });

  it("route refuses a body that isn't a sealed entry, and an id that isn't a ledger id", async () => {
    const { POST, GET } = await import("@/app/api/ledger/[id]/route");
    const params = (id: string) => ({ params: Promise.resolve({ id }) });
    const post = (body: unknown, id = "b".repeat(43)) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(body) }), params(id));
    expect((await post({ seq: 0, sealed: { iv: "AAAAAAAAAAAAAAAA", ct: "x" }, member: "plain text" })).status).toBe(400);
    expect((await post({ seq: 0, sealed: { iv: "short", ct: "x" } })).status).toBe(400);
    expect((await post({ seq: 0, sealed }, "../../etc")).status).toBe(400);
    expect((await post({ seq: 0, sealed })).status).toBe(201);
    const got = (await (await GET(new Request("http://x"), params("b".repeat(43)))).json()) as { entries: unknown[]; durable: boolean };
    expect(got).toEqual({ entries: [sealed], durable: true }); // JSON-file store (tests: a temp folder per worker)
  }, 30_000);
});
