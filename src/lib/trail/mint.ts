// What a member pastes to look a token up: a Solana token address, alone or inside a link
// (Solscan and CoinGecko's onchain pages end their path with it). Pure.
import bs58 from "bs58";

export type MintInput =
  | { readonly ok: true; readonly mint: string }
  | { readonly ok: false; readonly reason: "empty" | "not_an_address" };

const BASE58_WORD = /[1-9A-HJ-NP-Za-km-z]{32,44}/g;

/** True for a base58 string that decodes to exactly 32 bytes (a Solana address). */
export function isSolanaAddress(text: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text)) return false;
  try {
    return bs58.decode(text).length === 32;
  } catch {
    return false; // not base58: not an address
  }
}

/** The address in what was pasted. A link counts only if exactly one address appears in it. */
export function parseMintInput(raw: string): MintInput {
  const text = raw.trim();
  if (text === "") return { ok: false, reason: "empty" };
  if (isSolanaAddress(text)) return { ok: true, mint: text };
  if (!/^https?:\/\//i.test(text)) return { ok: false, reason: "not_an_address" };
  let path: string;
  try {
    path = new URL(text).pathname;
  } catch {
    return { ok: false, reason: "not_an_address" };
  }
  const found = [...new Set((path.match(BASE58_WORD) ?? []).filter(isSolanaAddress))];
  return found.length === 1 && found[0] !== undefined ? { ok: true, mint: found[0] } : { ok: false, reason: "not_an_address" };
}
