"use client";
// Put a club on /community or take it off: the member's wallet signs the plain listing message,
// and the server checks the signature and membership on chain. Shared by the club page and the
// demo seed script. Only the address, name and theme are sent.
import { apiFetch } from "@/lib/club/apiFetch";
import type { StoredClub } from "@/lib/club/store";
import { themeCategory } from "@/lib/coingecko/themes";
import { listingMessage, type ListingAction } from "./listing";

export type ListingReply = { ok: true } | { ok: false; code: unknown; status: number };

export async function sendListing(
  club: Pick<StoredClub, "multisig" | "name" | "theme">,
  member: string,
  signMessage: (message: Uint8Array) => Promise<Uint8Array>,
  action: ListingAction,
  seed: Uint8Array,
  profile: { readonly about?: string; readonly open?: boolean } = {},
): Promise<ListingReply> {
  const theme = themeCategory(club.theme) ?? "";
  const listing = action === "list";
  const fields = {
    action,
    multisig: club.multisig,
    name: listing ? club.name.trim().slice(0, 40) : "",
    theme: listing ? theme : "",
    about: listing ? (profile.about ?? "").replace(/\s+/g, " ").trim().slice(0, 140) : "",
    open: listing ? profile.open === true : false,
    issuedAtSec: Math.floor(Date.now() / 1000),
  };
  const signature = await signMessage(new TextEncoder().encode(listingMessage(fields)));
  const res = await apiFetch("/api/community/list", { method: "POST", json: { ...fields, member, signature: btoa(String.fromCharCode(...signature)) } }, [seed]);
  if (res.ok) return { ok: true };
  const body = (await res.json().catch(() => ({}))) as { error?: unknown };
  return { ok: false, code: body.error, status: res.status };
}
