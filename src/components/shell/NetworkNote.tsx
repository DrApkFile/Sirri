// "Running on Solana devnet": the one place the app says which network it is on, in the footers
// (the top bars carry no network label). Nothing on mainnet.
import { NETWORK } from "@/lib/network";

export const NETWORK_LINE = "Running on Solana devnet";

export function NetworkNote() {
  if (NETWORK !== "devnet") return null;
  return <span className="net-note">{NETWORK_LINE}</span>;
}
