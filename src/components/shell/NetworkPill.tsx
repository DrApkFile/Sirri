// A small "Devnet" pill for the top bars, in place of the old test-network banner. Hover or
// focus shows what it means; screen readers get the same words. Nothing on mainnet.
import { NETWORK } from "@/lib/network";

export const NETWORK_TIP = "Test network: no real money";

export function NetworkPill() {
  if (NETWORK !== "devnet") return null;
  return (
    <span className="net-pill" title={NETWORK_TIP} tabIndex={0} aria-label={`Devnet. ${NETWORK_TIP}`}>
      Devnet
      <span className="net-tip" aria-hidden="true">
        {NETWORK_TIP}
      </span>
    </span>
  );
}
