// F7/F16/F18 with Postgres (Neon in production; PGlite, a real Postgres, here): two server
// instances share one database. Neither can use a quote, attach a buy or take a ledger
// position the other already took; a change that loses the race is decided again on the
// new state. Bigints and the empty start behave as with the JSON files.
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Persisted, forgetLoadedStores, postgresBackend, serverBackend, type SqlClient } from "@/lib/store/persist";
import { STEPS, dropCheckTable, migrate } from "@/lib/store/migrations";

async function bare(): Promise<SqlClient> {
  const db = new PGlite();
  return { query: async (text, params) => (await db.query<Record<string, unknown>>(text, params)).rows };
}
async function database(): Promise<SqlClient> {
  const sql = await bare();
  await migrate(sql);
  return sql;
}

const Used = z.object({ used: z.record(z.string(), z.literal(true)) });
const claim = (cell: Persisted<z.infer<typeof Used>>, id: string) =>
  cell.transact((s) => {
    if (s.used[id] !== undefined) return { result: false, write: false };
    s.used[id] = true;
    return { result: true, write: true };
  });

describe("Postgres store (Neon)", { timeout: 60_000 }, () => {
  it("two instances racing for one quote: exactly one wins", async () => {
    const sql = await database();
    const a = new Persisted(postgresBackend(sql), "quotes", Used, () => ({ used: {} }));
    const b = new Persisted(postgresBackend(sql), "quotes", Used, () => ({ used: {} }));
    const results = await Promise.all([claim(a, "q1"), claim(b, "q1"), claim(a, "q1"), claim(b, "q1")]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await b.read()).toEqual({ used: { q1: true } });
  });

  it("concurrent changes to different keys are all kept (a lost race is retried, not dropped)", async () => {
    const sql = await database();
    const cells = [0, 1, 2, 3].map(() => new Persisted(postgresBackend(sql), "quotes", Used, () => ({ used: {} })));
    const results = await Promise.all(cells.map((c, i) => claim(c, `q${i}`)));
    expect(results).toEqual([true, true, true, true]);
    expect(Object.keys((await cells[0]!.read()).used).sort()).toEqual(["q0", "q1", "q2", "q3"]);
  });

  it("survives a restart: a new backend on the same database reads the state, bigints exact", async () => {
    const sql = await database();
    const schema = z.object({ units: z.bigint() });
    await new Persisted(postgresBackend(sql), "settle", schema, () => ({ units: 0n })).update((s) => {
      s.units = 18_446_744_073_709_551_615n;
    });
    expect((await new Persisted(postgresBackend(sql), "settle", schema, () => ({ units: 0n })).read()).units).toBe(18_446_744_073_709_551_615n);
  });

  it("refuses a stored state that doesn't match its shape instead of starting empty", async () => {
    const sql = await database();
    await new Persisted(postgresBackend(sql), "quotes", z.object({ used: z.string() }), () => ({ used: "x" })).update(() => undefined);
    await expect(new Persisted(postgresBackend(sql), "quotes", Used, () => ({ used: {} })).read()).rejects.toThrow(/refusing to start from empty/);
  });

  it("rejects a store name that isn't one of ours", async () => {
    const backend = postgresBackend(await database());
    await expect(backend.load("x; DROP TABLE sirri_state")).rejects.toThrow(/bad store name/);
  });

  it("migrations run once, in order, and a second run applies nothing", async () => {
    const sql = await bare();
    expect(await migrate(sql)).toEqual(STEPS.map((s) => s.id));
    expect(await migrate(sql)).toEqual([]);
    const cols = await sql.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'sirri_state' ORDER BY column_name", []);
    expect(cols.map((c) => c.column_name)).toEqual(["name", "state", "updated_at", "version"]);
  });

  it("an unmigrated database refuses with the command to run, and creates nothing", async () => {
    const sql = await bare();
    await expect(new Persisted(postgresBackend(sql), "quotes", Used, () => ({ used: {} })).read()).rejects.toThrow(/npm run db:migrate/);
    expect(await sql.query("SELECT to_regclass('sirri_state') AS t", [])).toEqual([{ t: null }]);
  });

  it("a check table is separate from the app's table, and only a check table can be dropped", async () => {
    const sql = await bare();
    await migrate(sql);
    await migrate(sql, "sirri_state_check");
    await new Persisted<z.infer<typeof Used>>(postgresBackend(sql, "sirri_state_check"), "quotes", Used, () => ({ used: {} })).update((s) => {
      s.used.q = true;
    });
    expect(await new Persisted(postgresBackend(sql), "quotes", Used, () => ({ used: {} })).read()).toEqual({ used: {} });
    await dropCheckTable(sql, "sirri_state_check");
    await expect(dropCheckTable(sql, "sirri_state")).rejects.toThrow(/refusing/);
    expect(await sql.query("SELECT to_regclass('sirri_state') IS NOT NULL AS t", [])).toEqual([{ t: true }]);
  });

  it("the app has no file fallback: without DATABASE_URL (and outside tests) the store refuses", async () => {
    forgetLoadedStores();
    const was = process.env.SIRRI_STORE;
    delete process.env.SIRRI_STORE;
    try {
      await expect(serverBackend()).rejects.toThrow(/DATABASE_URL is not set/);
    } finally {
      process.env.SIRRI_STORE = was;
      forgetLoadedStores();
    }
  });
});
