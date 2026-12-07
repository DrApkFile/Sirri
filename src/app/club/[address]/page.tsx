import { ClubDashboard } from "@/components/ClubDashboard";

export default async function Club({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  return (
    <main>
      <ClubDashboard multisig={address} />
    </main>
  );
}
