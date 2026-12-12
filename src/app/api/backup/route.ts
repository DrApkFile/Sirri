// POST /api/backup: save, read or delete a wallet's sealed club-key backup (D18). Only the wallet
// itself can, with a fresh signature. The server stores ciphertext it has no key for.
import { z } from "zod";
import type { RefusalCode } from "@/core/errors";
import { checkBackupRequest } from "@/lib/backup/check";
import { backupStore } from "@/lib/backup/store";
import { SealedBackup } from "@/lib/club/backupWire";
import { verifyWalletSignature } from "@/lib/community/verify";
import { ADDRESS, jsonBody, nowSec, problem } from "@/lib/dealer/routeKit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS: Partial<Record<RefusalCode, number>> = { BACKUP_UNSIGNED: 403, BACKUP_STALE: 400 };

const Body = z.strictObject({
  action: z.enum(["put", "get", "delete"]),
  wallet: z.string().regex(ADDRESS),
  issuedAtSec: z.number().int(),
  signature: z.base64().refine((s) => Buffer.from(s, "base64").length === 64, "64-byte signature"),
  backup: SealedBackup.optional(),
});

const noStore = { "cache-control": "no-store" };

export async function POST(req: Request): Promise<Response> {
  const parsed = await jsonBody(req, Body, "BACKUP_INVALID", "{ action, wallet, issuedAtSec, signature, backup? }");
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  const request = { action: b.action, wallet: b.wallet, issuedAtSec: b.issuedAtSec, signature: new Uint8Array(Buffer.from(b.signature, "base64")), ...(b.backup === undefined ? {} : { backup: b.backup }) };
  const checked = await checkBackupRequest(request, { nowSec: nowSec(), verify: verifyWalletSignature });
  if (!checked.ok) return problem(STATUS[checked.code] ?? 400, checked.code, checked.detail);
  try {
    if (request.action === "put" && request.backup !== undefined) {
      await backupStore.put(request.wallet, request.backup, nowSec());
      return Response.json({ ok: true }, { headers: noStore });
    }
    if (request.action === "delete") {
      await backupStore.remove(request.wallet, nowSec());
      return Response.json({ ok: true }, { headers: noStore });
    }
    const row = await backupStore.get(request.wallet);
    if (row.backup === null) return problem(404, "BACKUP_NOT_FOUND", "no backup for this wallet");
    return Response.json({ backup: row.backup, savedAtSec: row.savedAtSec }, { headers: noStore });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the backup couldn't be reached");
  }
}
