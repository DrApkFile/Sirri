// Chat attachments on the server (D19): each sealed file in its own row, named from a hash of the
// club and the file id, so one club's id never opens another club's file. A per-club index caps
// how many files and bytes a club keeps; the oldest are emptied past the cap. Ciphertext only.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { serverState } from "@/lib/store/persist";
import { SealedFile, type SealedFile as Sealed } from "@/lib/club/chatFile";

/** Per club: at most this many files and this many characters of ciphertext kept. */
export const FILES_KEEP = 40;
export const FILES_CT_KEEP = 40 * 1024 * 1024;

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);
const Index = z.object({ files: z.array(z.object({ id: z.string(), sender: z.string(), atSec: z.number().int(), size: z.number().int() })) });
const FileRow = z.object({ file: z.object({ sender: z.string(), atSec: z.number().int(), sealed: SealedFile }).nullable() });

const index = (multisig: string) => serverState(`chatfx-${hash(multisig)}`, Index, () => ({ files: [] }));
const row = (multisig: string, id: string) => serverState(`chatf-${hash(`${multisig}|${id}`)}`, FileRow, () => ({ file: null }));

export const chatFileStore = {
  /** Stores a sealed file; returns its new id. */
  async put(multisig: string, sender: string, atSec: number, sealed: Sealed): Promise<string> {
    const id = randomBytes(16).toString("hex");
    await (await row(multisig, id)).update((s) => {
      s.file = { sender, atSec, sealed };
    });
    const dropped = await (await index(multisig)).transact((s) => {
      s.files.push({ id, sender, atSec, size: sealed.ct.length });
      const out: string[] = [];
      let total = s.files.reduce((n, f) => n + f.size, 0);
      while (s.files.length > FILES_KEEP || (total > FILES_CT_KEEP && s.files.length > 1)) {
        const old = s.files.shift();
        if (old === undefined) break;
        total -= old.size;
        out.push(old.id);
      }
      return { result: out, write: true };
    });
    for (const old of dropped) {
      await (await row(multisig, old)).update((s) => {
        s.file = null;
      });
    }
    return id;
  },
  async get(multisig: string, id: string): Promise<{ sender: string; atSec: number; sealed: Sealed } | null> {
    return (await (await row(multisig, id)).read()).file;
  },
};
