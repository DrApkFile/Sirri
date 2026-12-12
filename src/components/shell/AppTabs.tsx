"use client";
// The app's four tabs: in the hamburger menu on every screen, and also a bar along the bottom on
// phones (the same links, styled by `.tabs-drawer` / `.tabs-bottom`).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { badgeText } from "@/lib/club/badges";
import { useBadges } from "./useBadges";

const TABS = [
  { href: "/app", label: "Clubs", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { href: "/app/research", label: "Research", icon: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.35-4.35M8 13l2-2 2 2 3-3" },
  { href: "/community", label: "Community", icon: "M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM22 19v-1a4 4 0 0 0-3-3.87M16 4.13a3 3 0 0 1 0 5.75" },
  { href: "/app/activity", label: "Activity", icon: "M22 12h-4l-3 9L9 3l-3 9H2" },
] as const;

/** Which tab a path belongs to: club pages, starting and joining a club sit under Clubs. */
export function tabFor(path: string): (typeof TABS)[number]["href"] | undefined {
  if (path.startsWith("/app/activity")) return "/app/activity";
  if (path.startsWith("/app/research")) return "/app/research";
  if (path.startsWith("/community")) return "/community";
  if (path === "/app" || path.startsWith("/club") || path.startsWith("/join")) return "/app";
  return undefined;
}

export function AppTabs({ placement }: { placement: "drawer" | "bottom" }) {
  const active = tabFor(usePathname());
  const badges = useBadges();
  const count = { "/app": badges.messages, "/app/research": 0, "/community": 0, "/app/activity": badges.votes } as const;
  const what = { "/app": "new messages", "/app/research": "", "/community": "", "/app/activity": "new votes" } as const;
  return (
    <nav className={placement === "drawer" ? "tabs tabs-drawer" : "tabs tabs-bottom"} aria-label="App">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={t.href === active ? "tab active" : "tab"} aria-current={t.href === active ? "page" : undefined}>
          <svg className="tab-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={t.icon} />
          </svg>
          <span>{t.label}</span>
          {badgeText(count[t.href]) === undefined ? null : (
            <span className="badge" aria-label={`${count[t.href]} ${what[t.href]}`}>
              {badgeText(count[t.href])}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
