// POST /api/community/list: list or unlist a club on /community. Needs a fresh message signed
// by a wallet that is a member of the club's multisig on chain. Stores only multisig, name, theme.
import { z } from "zod";
import type { RefusalCode } from "@/core/errors";
import { ABOUT_MAX, checkListing, NAME_MAX } from "@/lib/community/listing";
import { communityStore, MAX_LISTED } from "@/lib/community/store";
import { forgetClubChain, multisigMembers, serverConnection } from "@/lib/community/chain";
import { verifyWalletSignature } from "@/lib/community/verify";
import { ADDRESS, jsonBody, nowSec, problem } from "@/lib/dealer/routeKit";

const STATUS: Partial<Record<RefusalCode, number>> = { LISTING_UNSIGNED: 403, LISTING_NOT_MEMBER: 403, LISTING_UNREADABLE: 503 };

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  action: z.enum(["list", "unlist"]),
  multisig: z.string().regex(ADDRESS),
  name: z.string().max(NAME_MAX),
  theme: z.string().max(80),
  about: z.string().max(ABOUT_MAX).default(""),
  open: z.boolean().default(false),
  member: z.string().regex(ADDRESS),
  issuedAtSec: z.number().int(),
  signature: z.base64().refine((s) => Buffer.from(s, "base64").length === 64, "64-byte signature"),
});

export async function POST(req: Request): Promise<Response> {
  const parsed = await jsonBody(req, Body, "LISTING_INVALID", "{ action, multisig, name, theme, member, issuedAtSec, signature }");
  if (!parsed.ok) return parsed.res;
  const connection = serverConnection();
  if (connection === undefined) return problem(503, "CONFIG_MISSING", "HELIUS_API_KEY is not set");
  const request = { ...parsed.body, signature: new Uint8Array(Buffer.from(parsed.body.signature, "base64")) };
  const checked = await checkListing(request, { nowSec: nowSec(), verify: verifyWalletSignature, members: (m) => multisigMembers(connection, m) });
  if (!checked.ok) return problem(STATUS[checked.code] ?? 400, checked.code, checked.detail);
  try {
    if (request.action === "unlist") {
      await communityStore.unlist(request.multisig);
    } else if (!(await communityStore.list({ multisig: request.multisig, name: request.name, theme: request.theme, listedAtSec: nowSec(), about: request.about, open: request.open }))) {
      return problem(409, "LISTING_INVALID", `the page already lists ${MAX_LISTED} clubs`);
    }
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the listing couldn't be saved");
  }
  forgetClubChain();
  return Response.json({ ok: true, action: request.action });
}
