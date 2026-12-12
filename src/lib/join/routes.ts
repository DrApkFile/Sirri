// Shared by the /api/join routes (D20): statuses and the club's members read fresh from chain.
import "server-only";
import { z } from "zod";
import type { RefusalCode } from "@/core/errors";
import { multisigMembers, serverConnection } from "@/lib/community/chain";
import { problem } from "@/lib/routeHelpers";

const STATUS: Partial<Record<RefusalCode, number>> = {
  JOIN_STALE: 400,
  JOIN_UNSIGNED: 403,
  JOIN_CLOSED: 403,
  JOIN_ALREADY_MEMBER: 409,
  JOIN_FULL: 429,
  JOIN_NOT_FOUND: 404,
  JOIN_NOT_MEMBER: 403,
  CHAT_MEMBERS_UNREADABLE: 503,
};

export const joinRefusal = (code: RefusalCode, detail: string): Response => problem(STATUS[code] ?? 400, code, detail);

export const Signature = z.base64().refine((s) => Buffer.from(s, "base64").length === 64, "64-byte signature");
export const sigBytes = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, "base64"));

/** The members on chain right now (no cache: these routes are rare and a vote just changed them). */
export async function freshMembers(multisig: string): Promise<{ ok: true; members: readonly string[] } | { ok: false; res: Response }> {
  const connection = serverConnection();
  const members = connection === undefined ? undefined : await multisigMembers(connection, multisig);
  if (members === undefined) return { ok: false, res: joinRefusal("CHAT_MEMBERS_UNREADABLE", "the club's members couldn't be read from chain; nothing changed") };
  return { ok: true, members };
}

export const noStore = { "cache-control": "no-store" };
