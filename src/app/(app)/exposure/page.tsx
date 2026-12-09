import { WalletExposure } from "@/components/exposure/WalletExposure";

export const metadata = { title: "What strangers can see about your wallet · Sirri" };

export default function Exposure() {
  return (
    <main>
      <WalletExposure />
    </main>
  );
}
