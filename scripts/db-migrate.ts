// Brings the Neon database (DATABASE_URL in .env.local or the shell) up to date.
//   npm run db:migrate                     apply the migrations
//   npm run db:migrate -- --import .data   also copy the old JSON stores into stores Neon doesn't have yet
// An existing row in Neon is never overwritten. Prints names and versions, never the URL or any state.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { decodeState, neonClient, postgresBackend, stateTable } from "../src/lib/store/persist";
import { migrate } from "../src/lib/store/migrations";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (url === undefined || url === "") {
  console.error("DATABASE_URL is not set (.env.local or the shell).");
  process.exit(2);
}
const sql = await neonClient(url);
const table = stateTable();
const applied = await migrate(sql, table);
console.log(applied.length === 0 ? `${table}: already up to date` : `${table}: applied migration(s) ${applied.join(", ")}`);

const at = process.argv.indexOf("--import");
if (at !== -1) {
  const dir = process.argv[at + 1];
  if (dir === undefined || !existsSync(dir)) {
    console.error("--import needs a folder of store files (e.g. .data)");
    process.exit(2);
  }
  const backend = postgresBackend(sql, table);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const name = file.slice(0, -".json".length);
    const raw = decodeState(readFileSync(join(dir, file), "utf8")) as { $v?: unknown; state?: unknown };
    const state = raw !== null && typeof raw === "object" && raw.$v === 1 ? raw.state : raw;
    const saved = await backend.save(name, state, undefined);
    console.log(`${name}: ${saved ? "imported" : "already in Neon, left as it is"}`);
  }
}
