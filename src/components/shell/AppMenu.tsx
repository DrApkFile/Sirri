"use client";
// The app's hamburger menu: the three tabs (with their badges) and "paste a token". A dot on the
// button when any tab has something new.
import { badgeText } from "@/lib/club/badges";
import { TokenSearch } from "@/components/trail/TokenSearch";
import { AppTabs } from "./AppTabs";
import { NavDrawer } from "./NavDrawer";
import { useBadges } from "./useBadges";

export function AppMenu() {
  const badges = useBadges();
  return (
    <NavDrawer badge={badgeText(badges.messages + badges.votes)}>
      <AppTabs placement="drawer" />
      <div className="drawer-section">
        <TokenSearch label="Look up a token's trail" />
      </div>
    </NavDrawer>
  );
}
