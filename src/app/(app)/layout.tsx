// The app's frame: logo, tabs (top on desktop, bottom bar on phones), wallet, the test-network
// notice and the credits.
import Link from "next/link";
import type { ReactNode } from "react";
import { LogoIcon } from "@/components/brand/Logo";
import { ConnectButton } from "@/components/ConnectButton";
import { AppTabs } from "@/components/shell/AppTabs";
import { BadgeProvider } from "@/components/shell/useBadges";
import { NETWORK } from "@/lib/network";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <BadgeProvider>
    <div className="app">
      <header className="top">
        <Link href="/" className="brand" aria-label="Sirri home">
          <LogoIcon className="brand-icon" />
          <span>Sirri</span>
        </Link>
        <AppTabs placement="top" />
        <ConnectButton />
      </header>
      {NETWORK === "devnet" ? (
        <p className="testnet">
          Runs on Solana&apos;s test network: no real money. Stock tokens here are test mirrors, stand-ins that copy a real token&apos;s CoinGecko price.
        </p>
      ) : null}
      {children}
      <footer>
        Private balances by Helius Privacy Rings · private payments via Gloam&apos;s open-source relay · club votes by Squads · prices by{" "}
        <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
          CoinGecko
        </a>
      </footer>
      <AppTabs placement="bottom" />
    </div>
    </BadgeProvider>
  );
}
