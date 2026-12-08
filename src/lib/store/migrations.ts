// The database's shape, as numbered steps (`npm run db:migrate`). Each step runs once, in order,
// and is then recorded in `<table>_migrations`. Every step is IF NOT EXISTS, so one that ran but
// wasn't recorded (a crash in between) is safe to run again. Never edit a step that has run on
// Neon: add the next one.
import type { SqlClient } from "./persist";
import { stateTable } from "./persist";

interface Step {
  readonly id: number;
  readonly name: string;
  readonly sql: (table: string) => string;
}

export const STEPS: readonly Step[] = [
  {
    id: 1,
    name: "state table: one row per named store, versioned for compare-and-set",
    sql: (t) => `CREATE TABLE IF NOT EXISTS ${t} (name text PRIMARY KEY, version integer NOT NULL CHECK (version > 0), state text NOT NULL)`,
  },
  {
    id: 2,
    name: "when each store last changed",
    sql: (t) => `ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`,
  },
];

/** Applies the steps not yet recorded. Returns the ids it applied (empty: already up to date). */
export async function migrate(sql: SqlClient, table: string = stateTable()): Promise<number[]> {
  stateTable(table);
  const log = `${table}_migrations`;
  await sql.query(`CREATE TABLE IF NOT EXISTS ${log} (id integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`, []);
  const done = new Set((await sql.query(`SELECT id FROM ${log}`, [])).map((r) => Number(r.id)));
  const applied: number[] = [];
  for (const step of STEPS) {
    if (done.has(step.id)) continue;
    await sql.query(step.sql(table), []);
    await sql.query(`INSERT INTO ${log} (id, name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [step.id, step.name]);
    applied.push(step.id);
  }
  return applied;
}

/** Drops a state table and its migration log. Only for the restart check's own table. */
export async function dropCheckTable(sql: SqlClient, table: string): Promise<void> {
  stateTable(table);
  if (table === "sirri_state") throw new Error("refusing to drop the app's own state table");
  await sql.query(`DROP TABLE IF EXISTS ${table}`, []);
  await sql.query(`DROP TABLE IF EXISTS ${table}_migrations`, []);
}
