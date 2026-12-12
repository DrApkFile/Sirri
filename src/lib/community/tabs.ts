// The Community page's four tabs. The tab lives in the URL (/community?tab=themes), so links and
// the back button land on it. Pure.
export const COMMUNITY_TABS = ["discover", "themes", "following", "exposure"] as const;
export type CommunityTab = (typeof COMMUNITY_TABS)[number];

export function parseCommunityTab(raw: string | null | undefined): CommunityTab {
  return (COMMUNITY_TABS as readonly string[]).includes(raw ?? "") ? (raw as CommunityTab) : "discover";
}

/** The query string for `tab`, keeping the other parameters; Discover, the default, has none. */
export function communityTabQuery(search: string, tab: CommunityTab): string {
  const q = new URLSearchParams(search);
  if (tab === "discover") q.delete("tab");
  else q.set("tab", tab);
  return q.toString();
}
