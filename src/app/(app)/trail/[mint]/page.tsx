import { TrailPage } from "@/components/trail/TrailPage";

export const metadata = { title: "Token trail · Sirri" };

export default async function Trail({ params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  return (
    <main>
      <TrailPage mint={mint} />
    </main>
  );
}
