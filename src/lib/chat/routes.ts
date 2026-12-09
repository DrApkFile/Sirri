// Shared by the chat routes: the session key, the member list (cached a minute so 5-second
// polling can't drive RPC load) and refusals as responses.
import "server-only";
import { readServerEnv } from "@/config/env";
import type { RefusalCode } from "@/core/errors";
import { multisigMembers, serverConnection } from "@/lib/community/chain";
import { problem } from "@/lib/dealer/routeKit";
import { sessionKey } from "./session";

const MEMBERS_MS = 60_000;
const cache = new Map<string, { at: number; members: readonly string[] }>();

export async function cachedMembers(multisig: string): Promise<readonly string[] | undefined> {
  const hit = cache.get(multisig);
  if (hit !== undefined && Date.now() - hit.at < MEMBERS_MS) return hit.members;
  const connection = serverConnection();
  if (connection === undefined) return undefined;
  const members = await multisigMembers(connection, multisig);
  if (members !== undefined) cache.set(multisig, { at: Date.now(), members });
  return members;
}

export function chatKeyOrProblem(): { ok: true; key: Buffer } | { ok: false; res: Response } {
  const env = readServerEnv();
  if (!env.ok) return { ok: false, res: problem(503, env.code, env.detail) };
  if (env.value.DEALER_QUOTE_SECRET === undefined) return { ok: false, res: problem(503, "NOT_BUILT", "chat needs DEALER_QUOTE_SECRET on this server") };
  return { ok: true, key: sessionKey(env.value.DEALER_QUOTE_SECRET) };
}

const STATUS: Partial<Record<RefusalCode, number>> = {
  CHAT_SESSION_INVALID: 401,
  CHAT_SESSION_EXPIRED: 401,
  CHAT_NOT_MEMBER: 403,
  CHAT_MEMBERS_UNREADABLE: 503,
};

export const refusal = (code: RefusalCode, detail: string): Response => problem(STATUS[code] ?? 400, code, detail);
