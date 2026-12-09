"use client";
// The club page's four tabs as a segmented control (sticky under the top bar on phones). The
// tab lives in the URL (`/club/<x>?tab=votes`), so links and the back button land on it.
import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { badgeText } from "@/lib/club/badges";
import { CLUB_TABS, parseClubTab, tabQuery, type ClubTab } from "@/lib/club/tabs";

export type { ClubTab };

const LABEL: Record<ClubTab, string> = { home: "Home", votes: "Votes", chat: "Chat", members: "Members" };
const BADGE_WHAT: Partial<Record<ClubTab, string>> = { votes: "new votes", chat: "new messages" };

export function useClubTab(): [ClubTab, (tab: ClubTab) => void] {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab = parseClubTab(params.get("tab"));
  const go = useCallback(
    (next: ClubTab) => {
      const qs = tabQuery(params.toString(), next);
      router.replace(qs === "" ? path : `${path}?${qs}`, { scroll: false });
    },
    [params, router, path],
  );
  return [tab, go];
}

export function ClubTabs({ tab, onChange, badges }: { tab: ClubTab; onChange: (tab: ClubTab) => void; badges: Partial<Record<ClubTab, number>> }) {
  return (
    <div className="seg-wrap">
      <div className="seg" role="tablist" aria-label="Club">
        {CLUB_TABS.map((t) => {
          const badge = badgeText(badges[t] ?? 0);
          return (
            <button key={t} type="button" role="tab" id={`tab-${t}`} aria-controls={`panel-${t}`} aria-selected={tab === t} className={tab === t ? "seg-btn active" : "seg-btn"} onClick={() => onChange(t)}>
              {LABEL[t]}
              {badge === undefined ? null : (
                <span className="badge" aria-label={`${badges[t] ?? 0} ${BADGE_WHAT[t] ?? "new"}`}>
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
