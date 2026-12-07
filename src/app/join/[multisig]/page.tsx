import { JoinClub } from "@/components/JoinClub";

export default async function Join({ params }: { params: Promise<{ multisig: string }> }) {
  const { multisig } = await params;
  return (
    <main>
      <JoinClub multisig={multisig} />
    </main>
  );
}
