import { ClubsHomeInBrowser } from "@/components/BrowserOnly";

export const metadata = { title: "Your clubs · Sirri" };

export default function AppHome() {
  return (
    <main>
      <ClubsHomeInBrowser />
    </main>
  );
}
