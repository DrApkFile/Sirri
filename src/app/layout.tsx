import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { WalletProviders } from "@/components/WalletProviders";
import { ConnectButton } from "@/components/ConnectButton";
import { NETWORK } from "@/lib/network";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sirri: a private investment club for friends",
  description: "Pool money with friends and invest together. Only members can see what the club owns.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#0f1412" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProviders>
          <header className="top">
            <Link href="/" className="brand">
              sirri
            </Link>
            <Link href="/community" className="muted">
              Community
            </Link>
            <ConnectButton />
          </header>
          {NETWORK === "devnet" ? (
            <p className="notice" style={{ maxWidth: 728, margin: "0 auto" }}>
              This runs on Solana&apos;s test network: no real money. Stock tokens here are test mirrors, stand-ins that copy a real token&apos;s CoinGecko price.
            </p>
          ) : null}
          {children}
          <footer>
            Private balances by Helius Privacy Rings · private payments via Gloam&apos;s open-source relay · club votes by Squads · prices by{" "}
            <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              CoinGecko
            </a>
          </footer>
        </WalletProviders>
      </body>
    </html>
  );
}
