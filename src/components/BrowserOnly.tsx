"use client";
// The club and join pages run entirely in the browser: the club key is in the invite's
// #fragment and localStorage, which a server render can't see. Rendering them on the server
// only loaded the Solana SDKs there for nothing (and failed on Vercel with a 500 before the
// browser took over), so they load in the browser only.
import dynamic from "next/dynamic";

const Opening = () => <p className="muted">Opening club…</p>;

export const ClubDashboardInBrowser = dynamic(() => import("@/components/ClubDashboard").then((m) => m.ClubDashboard), { ssr: false, loading: Opening });
export const JoinClubInBrowser = dynamic(() => import("@/components/JoinClub").then((m) => m.JoinClub), { ssr: false, loading: Opening });
