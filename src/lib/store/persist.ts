// Server bookkeeping that must survive a restart (FAILURE_MODES F7, F16, F18): the shares
// ledger's ciphertexts, quotes, attached prices, issued settlements and the single-use sets.
// Behind one small interface so Neon can replace the JSON files without touching the stores.
// Only bookkeeping and ciphertext are stored: never a key, never a holding.
//
// JSON-file backend: one file per store in SIRRI_DATA_DIR (default `.data/`, gitignored),
// written whole to a temp file and renamed over the old one, so a crash leaves either the
// old state or the new one. One `next start` process only: two processes would overwrite
// each other's writes (that is what Neon is for). A file that can't be read is an error,
// never an empty store: an empty used-quote set would let a quote be filled twice.
import "server-only";
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import type { z } from "zod";

export interface StateBackend {
  /** True when what is saved outlives this process. */
  readonly durable: boolean;
  /** The saved state, or undefined if nothing was ever saved under `name`. Throws if it can't be read. */
  load(name: string): unknown;
  /** Saves the whole state under `name`. Throws if it can't be written; the caller then keeps the old state. */
  save(name: string, state: unknown): void;
}

const NAME = /^[a-z][a-z0-9-]{0,40}$/;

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

export function jsonFileBackend(dir: string): StateBackend {
  const root = resolve(dir);
  const file = (name: string) => {
    if (!NAME.test(name)) throw new Error(`bad store name ${name}`);
    return join(root, `${name}.json`);
  };
  return {
    durable: true,
    load(name) {
      const path = file(name);
      if (!existsSync(path)) return undefined;
      return JSON.parse(readFileSync(path, "utf8"), reviver) as unknown;
    },
    save(name, state) {
      mkdirSync(root, { recursive: true, mode: 0o700 });
      const path = file(name);
      const tmp = `${path}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(state, replacer), { mode: 0o600 });
      renameSync(tmp, path);
    },
  };
}

/** For tests that don't care about restarts. */
export function memoryBackend(): StateBackend {
  const saved = new Map<string, string>();
  return {
    durable: false,
    load: (name) => {
      const text = saved.get(name);
      return text === undefined ? undefined : (JSON.parse(text, reviver) as unknown);
    },
    save: (name, state) => {
      saved.set(name, JSON.stringify(state, replacer));
    },
  };
}

/**
 * One named state, loaded on first use and checked against its schema. `update` changes a
 * copy, saves it, and only then makes it current: a failed save changes nothing.
 */
export class Persisted<T> {
  #state: T | undefined;
  constructor(
    private readonly backend: StateBackend,
    private readonly name: string,
    private readonly schema: z.ZodType<T>,
    private readonly empty: () => T,
  ) {}

  get durable(): boolean {
    return this.backend.durable;
  }

  get value(): T {
    if (this.#state === undefined) {
      const raw = this.backend.load(this.name);
      if (raw === undefined) this.#state = this.empty();
      else {
        const parsed = this.schema.safeParse(raw);
        if (!parsed.success) throw new Error(`the saved ${this.name} store doesn't match its shape; refusing to start from empty`);
        this.#state = parsed.data;
      }
    }
    return this.#state;
  }

  update<R>(change: (draft: T) => R): R {
    const draft = structuredClone(this.value);
    const out = change(draft);
    this.backend.save(this.name, draft);
    this.#state = draft;
    return out;
  }
}

type Cache = { backend?: StateBackend; cells: Map<string, Persisted<unknown>> };
// On globalThis: a dev-server hot reload of one route must not make a second copy of a store
// (two copies would each save their own whole state and lose the other's writes).
const cache: Cache = ((globalThis as { __sirriStores?: Cache }).__sirriStores ??= { cells: new Map() });

/** The process's backend: JSON files in SIRRI_DATA_DIR, default `.data/`, until Neon replaces it. */
export function serverBackend(): StateBackend {
  cache.backend ??= jsonFileBackend(process.env.SIRRI_DATA_DIR ?? ".data");
  return cache.backend;
}

/** The one instance of a named store in this process. */
export function serverState<T>(name: string, schema: z.ZodType<T>, empty: () => T): Persisted<T> {
  let cell = cache.cells.get(name) as Persisted<T> | undefined;
  if (cell === undefined) {
    cell = new Persisted(serverBackend(), name, schema, empty);
    cache.cells.set(name, cell as Persisted<unknown>);
  }
  return cell;
}

/** Tests only: forget every loaded store, as a restart does. */
export function forgetLoadedStores(): void {
  cache.backend = undefined;
  cache.cells.clear();
}
