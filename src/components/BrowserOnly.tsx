"use client";
// The club and join pages run entirely in the browser: the club key is in the invite's
// #fragment and localStorage, which a server render can't see. Rendering them on the server
// only loaded the Solana SDKs there for nothing (and failed on Vercel with a 500 before the
// browser took over), so they load in the browser only. The Clubs and Activity tabs read the
// same stores and SDKs, so they load the same way.
import dynamic from "next/dynamic";

const Opening = () => <p className="muted">Opening club…</p>;
const Loading = () => <p className="muted">Loading…</p>;

export const ClubDashboardInBrowser = dynamic(() => import("@/components/ClubDashboard").then((m) => m.ClubDashboard), { ssr: false, loading: Opening });
export const JoinClubInBrowser = dynamic(() => import("@/components/JoinClub").then((m) => m.JoinClub), { ssr: false, loading: Opening });
export const ClubsHomeInBrowser = dynamic(() => import("@/components/shell/ClubsHome").then((m) => m.ClubsHome), { ssr: false, loading: Loading });
export const ActivityFeedInBrowser = dynamic(() => import("@/components/shell/ActivityFeed").then((m) => m.ActivityFeed), { ssr: false, loading: Loading });
export const ResearchFeedInBrowser = dynamic(() => import("@/components/research/ResearchFeed").then((m) => m.ResearchFeed), { ssr: false, loading: Loading });
