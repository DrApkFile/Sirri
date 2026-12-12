// POST /api/join/key: a member hands the club key to a wallet the club has voted in, sealed to that
// wallet's box key (D20). The server checks the member's signature over the exact box and that both
// wallets are members on chain, then stores a box it cannot open.
import { z } from "zod";
import { verifyWalletSignature } from "@/lib/community/verify";
import { checkHandover } from "@/lib/join/check";
import { freshMembers, joinRefusal, noStore, Signature, sigBytes } from "@/lib/join/routes";
import { joinStore } from "@/lib/join/store";
import { SealedKey } from "@/lib/join/wire";
import { ADDRESS, jsonBody, nowSec, problem } from "@/lib/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  multisig: z.string().regex(ADDRESS),
  wallet: z.string().regex(ADDRESS),
  by: z.string().regex(ADDRESS),
  issuedAtSec: z.number().int(),
  sealed: SealedKey,
  signature: Signature,
});

export async function POST(req: Request): Promise<Response> {
  const parsed = await jsonBody(req, Body, "JOIN_INVALID", "{ multisig, wallet, by, issuedAtSec, sealed, signature }");
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  try {
    const members = await freshMembers(b.multisig);
    if (!members.ok) return members.res;
    const checked = await checkHandover({ ...b, signature: sigBytes(b.signature) }, { nowSec: nowSec(), verify: verifyWalletSignature, members: members.members });
    if (!checked.ok) return joinRefusal(checked.code, checked.detail);
    const stored = await joinStore.handOver(b.multisig, b.wallet, { sealed: b.sealed, by: b.by, issuedAtSec: b.issuedAtSec, signature: b.signature });
    if (!stored) return joinRefusal("JOIN_NOT_FOUND", "that wallet has no join request waiting");
    return Response.json({ ok: true }, { headers: noStore });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the key couldn't be saved");
  }
}
