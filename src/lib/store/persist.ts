// Server bookkeeping that must survive a restart (FAILURE_MODES F7, F16, F18): the shares
// ledger's ciphertexts, quotes, attached prices, issued settlements and the single-use sets.
// Only bookkeeping and ciphertext are stored: never a key, never a holding.
//
// Each store is one named state with a version. Every change is read, change a copy, then
// write only if the version is still the one read (compare-and-set), retried on a conflict.
// So two server processes (Vercel instances) can't both use one quote or both append at one
// ledger position: the second write sees the new version, re-reads and decides again.
//
// Backends: Postgres (Neon, DATABASE_URL: one row per store; the app's only backend), or JSON
// files in SIRRI_DATA_DIR (tests only, SIRRI_STORE=json; one process). A state that can't be read is an
// error, never an empty store: an empty used-quote set would let a quote be filled twice.
import "server-only";
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { z } from "zod";

export interface Loaded {
  readonly state: unknown;
  readonly version: number;
}

export interface StateBackend {
  /** True when what is saved outlives this process. */
  readonly durable: boolean;
  /** The saved state and its version, or undefined if nothing was ever saved under `name`. Throws if it can't be read. */
  load(name: string): Promise<Loaded | undefined>;
  /**
   * Saves the whole state if the stored version is still `expected` (undefined: nothing stored
   * yet). False: someone else wrote first, nothing was saved. Throws if it can't be written.
   */
  save(name: string, state: unknown, expected: number | undefined): Promise<boolean>;
}

const NAME = /^[a-z][a-z0-9-]{0,40}$/;
const checkName = (name: string) => {
  if (!NAME.test(name)) throw new Error(`bad store name ${name}`);
};

/** bigint survives the round trip as {"$bigint":"123"}. */
function replacer(_key: string, value: unknown): unknown {
  return typeof value === "bigint" ? { $bigint: value.toString() } : value;
}
function reviver(_key: string, value: unknown): unknown {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const keys = Object.keys(value);
    const big = (value as { $bigint?: unknown }).$bigint;
    if (keys.length === 1 && typeof big === "string" && /^-?\d+$/.test(big)) return BigInt(big);
  }
  return value;
}
export const encodeState = (state: unknown): string => JSON.stringify(state, replacer);
export const decodeState = (text: string): unknown => JSON.parse(text, reviver) as unknown;

/** A file is `{"$v":1,"version":n,"state":…}`; a file from before versions is read as version 0. */
function unwrap(raw: unknown): Loaded {
  if (raw !== null && typeof raw === "object" && (raw as { $v?: unknown }).$v === 1) {
    const { version, state } = raw as { version?: unknown; state?: unknown };
    if (typeof version !== "number" || !Number.isInteger(version)) throw new Error("a store file has a bad version");
    return { state, version };
  }
  return { state: raw, version: 0 };
}

/** JSON files, one per store. One process only: the version check and the write are one synchronous step. */
export function jsonFileBackend(dir: string): StateBackend {
  const root = resolve(dir);
  const file = (name: string) => {
    checkName(name);
    return join(root, `${name}.json`);
  };
  const read = (name: string): Loaded | undefined => {
    const path = file(name);
    return existsSync(path) ? unwrap(decodeState(readFileSync(path, "utf8"))) : undefined;
  };
  return {
    durable: true,
    load: async (name) => read(name),
    save: async (name, state, expected) => {
      const current = read(name);
      if (current?.version !== expected) return false;
      mkdirSync(root, { recursive: true, mode: 0o700 });
      const path = file(name);
      const tmp = `${path}.${process.pid}.tmp`;
      writeFileSync(tmp, encodeState({ $v: 1, version: (expected ?? 0) + 1, state }), { mode: 0o600 });
      renameSync(tmp, path);
      return true;
    },
  };
}

/** For tests that don't care about restarts. */
export function memoryBackend(): StateBackend {
  const saved = new Map<string, { text: string; version: number }>();
  return {
    durable: false,
    load: async (name) => {
      const s = saved.get(name);
      return s === undefined ? undefined : { state: decodeState(s.text), version: s.version };
    },
    save: async (name, state, expected) => {
      if (saved.get(name)?.version !== expected) return false;
      saved.set(name, { text: encodeState(state), version: (expected ?? 0) + 1 });
      return true;
    },
  };
}

/** The one query function both Neon's driver and PGlite (tests) offer. */
export interface SqlClient {
  query(text: string, params: unknown[]): Promise<readonly Record<string, unknown>[]>;
}

/** The state table's name: `sirri_state`, or SIRRI_STATE_TABLE (the Neon restart check uses its own). */
const TABLE = /^[a-z][a-z0-9_]{0,40}$/;
export function stateTable(name: string | undefined = process.env.SIRRI_STATE_TABLE): string {
  const table = name === undefined || name === "" ? "sirri_state" : name;
  if (!TABLE.test(table)) throw new Error(`bad state table name ${table}`);
  return table;
}

/**
 * Postgres: one row per store. The update's `WHERE version = $n` is the compare-and-set.
 * The table comes from the migrations (`npm run db:migrate`, `migrate` in ./migrations); a
 * missing table is an error here, never created on the fly.
 */
export function postgresBackend(sql: SqlClient, table: string = stateTable()): StateBackend {
  stateTable(table);
  const missing = (e: unknown): never => {
    const text = e instanceof Error ? e.message : String(e);
    throw new Error(/does not exist/.test(text) ? `the database has no ${table} table: run npm run db:migrate` : text);
  };
  return {
    durable: true,
    load: async (name) => {
      checkName(name);
      const rows = await sql.query(`SELECT version, state FROM ${table} WHERE name = $1`, [name]).catch(missing);
      const row = rows[0];
      if (row === undefined) return undefined;
      if (typeof row.version !== "number" || typeof row.state !== "string") throw new Error(`the ${name} store row has an unexpected shape`);
      return { state: decodeState(row.state), version: row.version };
    },
    save: async (name, state, expected) => {
      checkName(name);
      const text = encodeState(state);
      const rows = await (expected === undefined
        ? sql.query(`INSERT INTO ${table} (name, version, state) VALUES ($1, 1, $2) ON CONFLICT (name) DO NOTHING RETURNING version`, [name, text])
        : sql.query(`UPDATE ${table} SET state = $2, version = version + 1, updated_at = now() WHERE name = $1 AND version = $3 RETURNING version`, [name, text, expected])
      ).catch(missing);
      return rows.length === 1;
    },
  };
}

/** Neon's HTTP driver as a SqlClient (server and scripts). */
export async function neonClient(url: string): Promise<SqlClient> {
  const { neon } = await import("@neondatabase/serverless");
  const sql = neon(url);
  return { query: (text, params) => sql.query(text, params) as Promise<Record<string, unknown>[]> };
}

/** How often a change is retried when another writer got there first. */
const MAX_ATTEMPTS = 8;

/** One named state, checked against its schema on every read. */
export class Persisted<T> {
  constructor(
    private readonly backend: StateBackend,
    private readonly name: string,
    private readonly schema: z.ZodType<T>,
    private readonly empty: () => T,
  ) {}

  get durable(): boolean {
    return this.backend.durable;
  }

  async #load(): Promise<{ state: T; version: number | undefined }> {
    const loaded = await this.backend.load(this.name);
    if (loaded === undefined) return { state: this.empty(), version: undefined };
    const parsed = this.schema.safeParse(loaded.state);
    if (!parsed.success) throw new Error(`the saved ${this.name} store doesn't match its shape; refusing to start from empty`);
    return { state: parsed.data, version: loaded.version };
  }

  async read(): Promise<T> {
    return (await this.#load()).state;
  }

  /**
   * Decides on the current state and, if `write`, saves the changed draft only if nobody wrote
   * meanwhile; otherwise reads again and decides again. A failed save throws and changes nothing.
   */
  async transact<R>(decide: (draft: T) => { readonly result: R; readonly write: boolean }): Promise<R> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const { state, version } = await this.#load();
      const draft = structuredClone(state);
      const { result, write } = decide(draft);
      if (!write) return result;
      if (await this.backend.save(this.name, draft, version)) return result;
    }
    throw new Error(`the ${this.name} store is busy; try again`);
  }

  async update(change: (draft: T) => void): Promise<void> {
    await this.transact((draft) => {
      change(draft);
      return { result: undefined, write: true };
    });
  }
}

type Cache = { backend?: StateBackend; cells: Map<string, Persisted<unknown>> };
// On globalThis: a dev-server hot reload must not build a second backend.
const cache: Cache = ((globalThis as { __sirriStores?: Cache }).__sirriStores ??= { cells: new Map() });

/**
 * Neon when DATABASE_URL is set. JSON files in SIRRI_DATA_DIR only when SIRRI_STORE=json, which
 * the tests set (tests/setup.ts): the app itself never falls back to files, because a second
 * instance (Vercel) wouldn't see them. Neither set: every store call fails, so nothing is
 * promised that isn't kept (STORE_UNAVAILABLE at the routes).
 */
export async function serverBackend(): Promise<StateBackend> {
  if (cache.backend !== undefined) return cache.backend;
  const url = process.env.DATABASE_URL;
  if (url !== undefined && url !== "") {
    cache.backend = postgresBackend(await neonClient(url));
  } else if (process.env.SIRRI_STORE === "json") {
    cache.backend = jsonFileBackend(process.env.SIRRI_DATA_DIR ?? ".data");
  } else {
    throw new Error("DATABASE_URL is not set, so the server has nowhere to keep its records");
  }
  return cache.backend;
}

/** The named store on this process's backend. */
export async function serverState<T>(name: string, schema: z.ZodType<T>, empty: () => T): Promise<Persisted<T>> {
  let cell = cache.cells.get(name) as Persisted<T> | undefined;
  if (cell === undefined) {
    cell = new Persisted(await serverBackend(), name, schema, empty);
    cache.cells.set(name, cell as Persisted<unknown>);
  }
  return cell;
}

/** Tests only: forget the backend and stores, as a restart does. */
export function forgetLoadedStores(): void {
  cache.backend = undefined;
  cache.cells.clear();
}
