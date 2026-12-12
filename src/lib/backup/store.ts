// Sealed club-key backups (D18): one row per wallet, named from a hash of the wallet so the row
// list doesn't spell out addresses. The server holds only ciphertext it can't open.
import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { serverState } from "@/lib/store/persist";
import { SealedBackup } from "@/lib/club/backupWire";

const Row = z.object({ backup: SealedBackup.nullable(), savedAtSec: z.number().int() });
type Row = z.infer<typeof Row>;

const rowName = (wallet: string) => `kb-${createHash("sha256").update(`sirri-backup|${wallet}`).digest("hex").slice(0, 32)}`;
const row = (wallet: string) => serverState<Row>(rowName(wallet), Row, () => ({ backup: null, savedAtSec: 0 }));

export const backupStore = {
  async get(wallet: string): Promise<Row> {
    return (await row(wallet)).read();
  },
  async put(wallet: string, backup: SealedBackup, atSec: number): Promise<void> {
    await (await row(wallet)).update((s) => {
      s.backup = backup;
      s.savedAtSec = atSec;
    });
  },
  async remove(wallet: string, atSec: number): Promise<void> {
    await (await row(wallet)).update((s) => {
      s.backup = null;
      s.savedAtSec = atSec;
    });
  },
};
