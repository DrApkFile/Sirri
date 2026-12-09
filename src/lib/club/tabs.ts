// The club page's tabs, as kept in the URL (`/club/<x>?tab=votes`). Pure.
export const CLUB_TABS = ["home", "votes", "chat", "members"] as const;
export type ClubTab = (typeof CLUB_TABS)[number];

/** Any unknown or missing `?tab=` is Home. */
export function parseClubTab(value: string | null): ClubTab {
  return (CLUB_TABS as readonly string[]).includes(value ?? "") ? (value as ClubTab) : "home";
}

/** The query string after moving to `tab`, keeping any other parameters; Home drops `tab`. */
export function tabQuery(current: string, tab: ClubTab): string {
  const query = new URLSearchParams(current);
  if (tab === "home") query.delete("tab");
  else query.set("tab", tab);
  return query.toString();
}
