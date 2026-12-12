"use client";
// The club's Members tab: everyone's share (with "Find my payments"), the invite link, listing
// on /community, and what outsiders can see on Solscan.
import type { Nav } from "@/core/nav";
import type { LedgerLoad } from "@/lib/club/ledgerClient";
import type { ClubSnapshot } from "@/lib/club/snapshot";
import type { StoredClub } from "@/lib/club/store";
import { Shares } from "@/components/Shares";
import { CommunityListing } from "@/components/CommunityListing";
import { JoinRequests } from "./JoinRequests";
import { PrivacyPanel } from "@/components/PrivacyPanel";
import { useToast } from "@/components/ui/Toast";

export function MembersTab({ club, seed, snap, ledger, nav, onChange }: { club: StoredClub; seed: Uint8Array; snap: ClubSnapshot; ledger: LedgerLoad; nav: Nav; onChange: () => void }) {
  const toast = useToast();
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(club.inviteUrl);
      toast("Invite link copied");
    } catch {
      toast("Couldn't copy: select the link and copy it by hand", "error");
    }
  }
  return (
    <>
      <Shares club={club} seed={seed} snap={snap} ledger={ledger} nav={nav} onChange={onChange} />
      <section className="card">
        <h2>Invite</h2>
        <p className="muted">Anyone with this link can see inside the club, so send it only to members. The key in it never reaches Sirri&apos;s server.</p>
        <p className="mono invite">{club.inviteUrl}</p>
        <button className="btn" type="button" onClick={() => void copyInvite()}>
          Copy invite link
        </button>
      </section>
      <CommunityListing club={club} seed={seed} />
      <JoinRequests club={club} seed={seed} />
      <PrivacyPanel vault={club.vault} multisig={club.multisig} />
    </>
  );
}
