import { ClubDashboardInBrowser } from "@/components/BrowserOnly";

export default async function Club({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return (
    <main>
      <ClubDashboardInBrowser multisig={address} />
    </main>
  );
}
