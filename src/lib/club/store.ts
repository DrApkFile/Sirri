"use client";
// Clubs this browser has joined. A per-viewer convenience: the invite link is the real
// record, so losing this only means re-opening the link. Never sent anywhere.
import { z } from "zod";

const KEY = "sirri.clubs.v1";

export const StoredClubSchema = z.strictObject({
  multisig: z.string(),
  vault: z.string(),
  seedB64u: z.string().length(43),
  name: z.string(),
  theme: z.string(),
  inviteUrl: z.string(),
});
export type StoredClub = z.infer<typeof StoredClubSchema>;

const Stored = z.array(StoredClubSchema);

export function loadClubs(): StoredClub[] {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return []; // storage blocked (private mode / sandboxed frame): behave as a fresh browser
  }
  if (raw === null) return [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return [];
  }
  const parsed = Stored.safeParse(json);
  return parsed.success ? parsed.data : [];
}

export function saveClub(club: StoredClub): boolean {
  const next = [...loadClubs().filter((c) => c.multisig !== club.multisig), club];
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
    return true;
  } catch {
    return false; // caller tells the user to keep the invite link
  }
}

/** Add clubs from a backup that this browser doesn't have yet; never overwrites one it has. Returns how many were added. */
export function mergeClubs(clubs: readonly StoredClub[]): number {
  const have = loadClubs();
  const known = new Set(have.map((c) => c.multisig));
  const add = clubs.filter((c) => !known.has(c.multisig));
  if (add.length === 0) return 0;
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...have, ...add]));
    return add.length;
  } catch {
    return 0;
  }
}

export function findClub(multisig: string): StoredClub | undefined {
  return loadClubs().find((c) => c.multisig === multisig);
}
