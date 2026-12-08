// Every test worker gets its own empty data folder, so no test writes into the repo's `.data/`.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.SIRRI_DATA_DIR = mkdtempSync(join(tmpdir(), "sirri-test-data-"));
// Tests never reach a real database, even if the shell has DATABASE_URL set.
delete process.env.DATABASE_URL;
