// Each wallet's sealed sync blob (D21): one row per wallet, named from a hash of the wallet (the
// same rows the D18 backup used, so old backups carry over). The server holds only ciphertext it
// can't open, and a version number so two devices can't overwrite each other blindly.
import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { serverState } from "@/lib/store/persist";
import { SealedVault } from "./wire";

const Row = z.object({ backup: SealedVault.nullable(), savedAtSec: z.number().int(), version: z.number().int().optional() });
type Row = z.infer<typeof Row>;

const rowName = (wallet: string) => `kb-${createHash("sha256").update(`sirri-backup|${wallet}`).digest("hex").slice(0, 32)}`;
const row = (wallet: string) => serverState<Row>(rowName(wallet), Row, () => ({ backup: null, savedAtSec: 0 }));

export const syncStore = {
  async get(wallet: string): Promise<{ sealed: SealedVault | null; version: number; savedAtSec: number }> {
    const r = await (await row(wallet)).read();
    return { sealed: r.backup, version: r.version ?? 0, savedAtSec: r.savedAtSec };
  },
  /** Saves only if the row is still at `ifVersion`; otherwise returns the version it is at. */
  async put(wallet: string, sealed: SealedVault, ifVersion: number, atSec: number): Promise<{ ok: true; version: number } | { ok: false; version: number }> {
    return (await row(wallet)).transact<{ ok: true; version: number } | { ok: false; version: number }>((s) => {
      const at = s.version ?? 0;
      if (at !== ifVersion) return { result: { ok: false as const, version: at }, write: false };
      s.backup = sealed;
      s.savedAtSec = atSec;
      s.version = at + 1;
      return { result: { ok: true as const, version: at + 1 }, write: true };
    });
  },
  async remove(wallet: string, atSec: number): Promise<void> {
    await (await row(wallet)).update((s) => {
      s.backup = null;
      s.savedAtSec = atSec;
      s.version = (s.version ?? 0) + 1;
    });
  },
};
