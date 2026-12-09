// Shared by the chat routes: the session key and refusals as responses. The member list is in
// ./members (it loads the Squads SDK).
import "server-only";
import { readServerEnv } from "@/config/env";
import type { RefusalCode } from "@/core/errors";
import { problem } from "@/lib/routeHelpers";
import { sessionKey } from "./session";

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
