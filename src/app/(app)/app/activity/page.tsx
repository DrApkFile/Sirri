import { ActivityFeedInBrowser } from "@/components/BrowserOnly";

export const metadata = { title: "Activity · Sirri" };

export default function Activity() {
  return (
    <main>
      <ActivityFeedInBrowser />
    </main>
  );
}
