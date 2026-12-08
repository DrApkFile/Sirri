// /demo: the read-only demo club for judges (task 11). No wallet, no club key. See DemoClub.
import * as multisig from "@sqds/multisig";
import { PublicKey } from "@solana/web3.js";
import { DemoClub } from "@/components/DemoClub";
import { demoTransactions, parseDemoSnapshot } from "@/lib/demo/snapshot";
import demoFile from "@/lib/demo/demo-club.json";
import runEvidence from "../../../../evidence/g1-devnet-club-run.json";
import cashOutEvidence from "../../../../evidence/cashout-devnet-run.json";

export const metadata = { title: "Demo club (read-only) · Sirri" };

/** The club of the recorded runs (`evidence/cashout-devnet-run.json` names it). */
const RUN_CLUB = cashOutEvidence.multisig;

export default function Demo() {
  const parsed = parseDemoSnapshot(demoFile);
  // A snapshot of some other club would not match the transactions listed: show it only for the run's club.
  const snapshot = parsed?.recorded === true && parsed.club.multisig === RUN_CLUB ? parsed : undefined;
  const [vault] = multisig.getVaultPda({ multisigPda: new PublicKey(RUN_CLUB), index: 0 });
  return (
    <main>
      <DemoClub
        snapshot={snapshot}
        club={{ multisig: RUN_CLUB, vault: vault.toBase58(), theme: snapshot?.club.theme ?? "xstocks" }}
        transactions={demoTransactions(runEvidence, cashOutEvidence, RUN_CLUB)}
      />
    </main>
  );
}
