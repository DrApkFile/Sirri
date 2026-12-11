// GET /api/community: the listed clubs with their public facts (example clubs, created by
// Sirri's operator, apart), the activity feed and the
// themes they chose, and the live counts (task 16). No holdings, value or performance: there is no field for them.
import { activeRanking, activityFeed, clubRows, clubThemes, exampleRows, knownClubs, liveCounts } from "@/lib/community/listing";
import { settleStore } from "@/lib/dealer/settleIssue";
import { communityStore } from "@/lib/community/store";
import { readClubChain } from "@/lib/community/chain";
import { nowSec, problem } from "@/lib/dealer/routeKit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const listed = await communityStore.all();
    const [indices, priced] = await Promise.all([settleStore.attachedIndices(), settleStore.pricedBuys()]);
    const known = knownClubs(listed, priced);
    const chain = await readClubChain(known.map((multisig) => ({ multisig })), indices);
    const now = nowSec();
    return Response.json({
      clubs: clubRows(listed, chain.facts, now),
      examples: exampleRows(listed, chain.facts, now),
      active: activeRanking(listed, chain.facts, now),
      activity: activityFeed(listed, chain.facts, now),
      themes: clubThemes(listed),
      counts: liveCounts(known, priced, chain.facts, chain.executedBuys, now),
    });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the list couldn't be read");
  }
}
