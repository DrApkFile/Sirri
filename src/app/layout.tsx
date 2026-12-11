import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { WalletProviders } from "@/components/WalletProviders";
// Self-hosted faces (same as Percsmarket); bundled at build time, no network fetch.
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sirri: a private investment club for friends",
  description: "Pool money with friends and invest together. Only members can see what the club owns.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#F5F5F5", interactiveWidget: "resizes-content", viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProviders>{children}</WalletProviders>
      </body>
    </html>
  );
}
