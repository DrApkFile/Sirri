// Dev only: is a member's browser wallet able to co-sign a version 1 transaction (T9 option a)?
// `next build` sets NODE_ENV=production, so this page is a 404 in every production build.
import { notFound } from "next/navigation";
import { WalletSigningCheck } from "@/components/dev/WalletSigningCheck";

export default function WalletSigningPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main>
      <h1>Wallet signing check (dev)</h1>
      <p className="lede">
        Asks your wallet to sign harmless memo transactions in the two shapes atomic settlement could use. Nothing is sent and nothing is spent. Run it once
        with Phantom and once with Solflare.
      </p>
      <WalletSigningCheck />
    </main>
  );
}
