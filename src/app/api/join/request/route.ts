// POST /api/join/request: a wallet asks to join a club listed as open (D20). The request carries
// the joiner's box public key and a ticket hash, signed by the wallet. No club key, ever.
import { z } from "zod";
import { communityStore } from "@/lib/community/store";
import { verifyWalletSignature } from "@/lib/community/verify";
import { checkJoinAsk } from "@/lib/join/check";
import { freshMembers, joinRefusal, noStore, Signature, sigBytes } from "@/lib/join/routes";
import { joinStore } from "@/lib/join/store";
import { BOX_KEY, TICKET_HASH } from "@/lib/join/wire";
import { ADDRESS, jsonBody, nowSec, problem } from "@/lib/routeHelpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.strictObject({
  multisig: z.string().regex(ADDRESS),
  wallet: z.string().regex(ADDRESS),
  boxKey: z.string().regex(BOX_KEY),
  ticketHash: z.string().regex(TICKET_HASH),
  issuedAtSec: z.number().int(),
  signature: Signature,
});

export async function POST(req: Request): Promise<Response> {
  const parsed = await jsonBody(req, Body, "JOIN_INVALID", "{ multisig, wallet, boxKey, ticketHash, issuedAtSec, signature }");
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  try {
    const listed = (await communityStore.all()).find((c) => c.multisig === b.multisig);
    const members = await freshMembers(b.multisig);
    if (!members.ok) return members.res;
    const now = nowSec();
    const ask = { multisig: b.multisig, wallet: b.wallet, boxKey: b.boxKey, ticketHash: b.ticketHash, issuedAtSec: b.issuedAtSec, signature: sigBytes(b.signature) };
    const checked = await checkJoinAsk(ask, { nowSec: now, verify: verifyWalletSignature, open: listed?.open === true, members: members.members });
    if (!checked.ok) return joinRefusal(checked.code, checked.detail);
    const saved = await joinStore.ask(b.multisig, b.wallet, { boxKey: b.boxKey, ticketHash: b.ticketHash, issuedAtSec: b.issuedAtSec, signature: b.signature, askedAtSec: now });
    if (saved === "full") return joinRefusal("JOIN_FULL", "the club has too many requests waiting");
    return Response.json({ ok: true }, { headers: noStore });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the request couldn't be saved");
  }
}
