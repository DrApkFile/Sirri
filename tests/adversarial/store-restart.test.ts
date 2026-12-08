// F7/F16/F18: the open buy (quote, attached price, issued settlement, single-use sets) and the
// shares ledger survive a server restart. The restart is real: two separate Node processes
// share only the data folder. Also: a store file that can't be read fails closed, and a
// failed save changes nothing.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { GET as attachedPrice } from "@/app/api/dealer/bind/route";
import { Persisted, forgetLoadedStores, jsonFileBackend, memoryBackend, type StateBackend } from "@/lib/store/persist";

const MULTISIG = "AqF5gAGgT6juFdvmgoVNRYRdVPvNAUngiuktAtyH2bzL";
const LEDGER_ID = "L".repeat(43);

function runServerProcess(dir: string, mode: "write" | "read"): unknown {
  const out = execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "tests/scripts/restart-child.ts", mode, LEDGER_ID, MULTISIG], {
    env: { ...process.env, SIRRI_DATA_DIR: dir },
    encoding: "utf8",
  });
  const last = out.trim().split("\n").at(-1);
  if (last === undefined) throw new Error("the child printed nothing");
  return JSON.parse(last) as unknown;
}

afterEach(() => {
  forgetLoadedStores();
});

describe("store survives a restart", () => {
  // Each child is a fresh Node process with tsx; under a full parallel run one has taken ~15 s,
  // so the limit leaves room without hiding a hang.
  it("F7/F18: after a restart the open buy and the shares are still there", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sirri-restart-"));
    expect(runServerProcess(dir, "write")).toEqual({ wrote: true });
    const after = runServerProcess(dir, "read");
    expect(after).toMatchObject({
      shares: { entries: [{ iv: "AAAAAAAAAAAAAAAA", ct: "c2hhcmUtb25l" }], durable: true },
      attached: { assetUnits: "2775", payUnits: "33000000", terms: { asset: { symbol: "tSPYx" } }, boundAtSec: 1_900_000_100 },
      issued: { member: "AtQpGGfHydjU877goX2fAexeDTKQYj3a1xeakgDwxrGV", transaction: "AQID", lastValidBlockHeight: "518000000" },
      quoteUsed: true,
      quoteBound: true,
      filled: true,
      claimAgain: false,
    });
    // The members' view of the attached price, through the real route, from what the first process wrote.
    const before = process.env.SIRRI_DATA_DIR;
    process.env.SIRRI_DATA_DIR = dir;
    forgetLoadedStores();
    try {
      const res = await attachedPrice(new Request(`http://x/api/dealer/bind?multisig=${MULTISIG}&index=2`));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ quote: { assetUnits: "2775", payUnits: "33000000" }, terms: { asset: { symbol: "tSPYx" } }, boundAtSec: 1_900_000_100 });
    } finally {
      process.env.SIRRI_DATA_DIR = before;
    }
  }, 120_000);

  it("F7: a store file that can't be read refuses instead of starting empty", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sirri-corrupt-"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "quotes.json"), JSON.stringify({ issued: {}, used: "not a set" }));
    const cell = new Persisted(jsonFileBackend(dir), "quotes", z.object({ issued: z.record(z.string(), z.unknown()), used: z.record(z.string(), z.literal(true)) }), () => ({ issued: {}, used: {} }));
    await expect(cell.read()).rejects.toThrow(/refusing to start from empty/);
    writeFileSync(join(dir, "quotes.json"), "{ half a file");
    const again = new Persisted(jsonFileBackend(dir), "quotes", z.object({}), () => ({}));
    await expect(again.read()).rejects.toThrow();
  });

  it("a failed save keeps the old state", async () => {
    const inner = memoryBackend();
    let failing = false;
    const flaky: StateBackend = {
      durable: true,
      load: (n) => inner.load(n),
      save: async (n, st, v) => {
        if (failing) throw new Error("disk full");
        return inner.save(n, st, v);
      },
    };
    const cell = new Persisted(flaky, "ledger", z.object({ n: z.bigint() }), () => ({ n: 0n }));
    await cell.update((st) => {
      st.n = 5n;
    });
    failing = true;
    await expect(
      cell.update((st) => {
        st.n = 6n;
      }),
    ).rejects.toThrow("disk full");
    expect((await cell.read()).n).toBe(5n);
  });

  it("reads a store file written before versions (live run 3's .data) as version 0", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sirri-legacy-"));
    writeFileSync(join(dir, "ledger.json"), JSON.stringify({ ledgers: { x: [] } }));
    const cell = new Persisted<{ ledgers: Record<string, unknown[]> }>(jsonFileBackend(dir), "ledger", z.object({ ledgers: z.record(z.string(), z.array(z.unknown())) }), () => ({ ledgers: {} }));
    expect(await cell.read()).toEqual({ ledgers: { x: [] } });
    await cell.update((st) => {
      st.ledgers.y = [];
    });
    expect(Object.keys((await cell.read()).ledgers)).toEqual(["x", "y"]);
  });

  it("bigints round-trip through the JSON file exactly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sirri-bigint-"));
    const schema = z.object({ units: z.bigint(), note: z.object({ $bigint: z.string() }) });
    const a = new Persisted(jsonFileBackend(dir), "settle", schema, () => ({ units: 0n, note: { $bigint: "x" } }));
    await a.update((st) => {
      st.units = 18_446_744_073_709_551_615n;
    });
    const b = new Persisted(jsonFileBackend(dir), "settle", schema, () => ({ units: 0n, note: { $bigint: "x" } }));
    expect((await b.read()).units).toBe(18_446_744_073_709_551_615n);
    expect((await b.read()).note).toEqual({ $bigint: "x" });
  });
});
