// Gloam screens every account a relayed transaction names: its OFAC Solana list first,
// then Chainalysis if configured. We keep the OFAC list check (same file as Gloam's)
// and skip Chainalysis, which needs Gloam's account.
import ofacSolana from "../lib/solanaRings/ofacSolana.json" with { type: "json" };

const OFAC_SOLANA: ReadonlySet<string> = new Set((ofacSolana as { addresses: string[] }).addresses);

export async function screenOtherChainAddresses(addresses: readonly string[]): Promise<boolean> {
  const list = [...new Set(addresses.filter((a) => typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)))];
  return !list.some((a) => OFAC_SOLANA.has(a));
}
