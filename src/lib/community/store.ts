// The clubs listed on /community: only the multisig, the name, the theme and when it was
// listed. Nothing about members, money or holdings is stored. Neon or a JSON file (D9).
import "server-only";
import { z } from "zod";
import { serverState } from "@/lib/store/persist";
import type { Listed } from "./listing";

const CommunityState = z.object({
  clubs: z.record(z.string(), z.object({ name: z.string(), theme: z.string(), listedAtSec: z.number().int() })),
});
type CommunityState = z.infer<typeof CommunityState>;

/** A cap so a flood of listings can't grow the page or the chain reads without bound. */
export const MAX_LISTED = 200;

const state = () => serverState<CommunityState>("community", CommunityState, () => ({ clubs: {} }));

export const communityStore = {
  async all(): Promise<Listed[]> {
    const s = await (await state()).read();
    return Object.entries(s.clubs).map(([multisig, c]) => ({ multisig, ...c }));
  },
  /** False when the list is full and this club isn't on it already. */
  async list(l: Listed): Promise<boolean> {
    return (await state()).transact((s) => {
      if (s.clubs[l.multisig] === undefined && Object.keys(s.clubs).length >= MAX_LISTED) return { result: false, write: false };
      s.clubs[l.multisig] = { name: l.name, theme: l.theme, listedAtSec: s.clubs[l.multisig]?.listedAtSec ?? l.listedAtSec };
      return { result: true, write: true };
    });
  },
  async unlist(multisig: string): Promise<void> {
    await (await state()).update((s) => {
      delete s.clubs[multisig];
    });
  },
};
