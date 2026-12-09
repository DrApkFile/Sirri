// GET /api/community: the listed clubs with their public facts, the activity feed and the
// themes they chose. No holdings, value or performance: there is no field for them.
import { activeRanking, activityFeed, clubRows, clubThemes } from "@/lib/community/listing";
import { settleStore } from "@/lib/dealer/settleIssue";
import { communityStore } from "@/lib/community/store";
import { readClubChain } from "@/lib/community/chain";
import { nowSec, problem } from "@/lib/dealer/routeKit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const listed = await communityStore.all();
    const chain = await readClubChain(listed, await settleStore.attachedIndices());
    const now = nowSec();
    return Response.json({
      clubs: clubRows(listed, chain.facts, now),
      active: activeRanking(listed, chain.facts, now),
      activity: activityFeed(listed, chain.recent, now),
      themes: clubThemes(listed),
    });
  } catch (e) {
    return problem(503, "STORE_UNAVAILABLE", e instanceof Error ? e.message : "the list couldn't be read");
  }
}
