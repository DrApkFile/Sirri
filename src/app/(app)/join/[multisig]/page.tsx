import { JoinClubInBrowser } from "@/components/BrowserOnly";

export default async function Join({ params }: { params: Promise<{ multisig: string }> }) {
  const { multisig } = await params;
  return (
    <main>
      <JoinClubInBrowser multisig={multisig} />
    </main>
  );
}
