import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { WalletProviders } from "@/components/WalletProviders";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sirri: a private investment club for friends",
  description: "Pool money with friends and invest together. Only members can see what the club owns.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#F5F5F5", interactiveWidget: "resizes-content" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProviders>{children}</WalletProviders>
      </body>
    </html>
  );
}
