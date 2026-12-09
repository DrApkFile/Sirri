// The app's frame: logo with the network pill, tabs (top on desktop, bottom bar on phones),
// "paste a token" (its own row on phones), wallet, toasts and the credits.
import Link from "next/link";
import type { ReactNode } from "react";
import { LogoIcon } from "@/components/brand/Logo";
import { ConnectButton } from "@/components/ConnectButton";
import { AppTabs } from "@/components/shell/AppTabs";
import { BadgeProvider } from "@/components/shell/useBadges";
import { NetworkPill } from "@/components/shell/NetworkPill";
import { ToastProvider } from "@/components/ui/Toast";
import { TokenSearch } from "@/components/trail/TokenSearch";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <BadgeProvider>
    <ToastProvider>
    <div className="app">
      <header className="top">
        <div className="brand-row">
          <Link href="/" className="brand" aria-label="Sirri home">
            <LogoIcon className="brand-icon" />
            <span>Sirri</span>
          </Link>
          <NetworkPill />
        </div>
        <AppTabs placement="top" />
        <TokenSearch compact />
        <ConnectButton />
      </header>
      {children}
      <footer>
        Private balances by Helius Privacy Rings · private payments via Gloam&apos;s open-source relay · club votes by Squads · prices by{" "}
        <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
          CoinGecko
        </a>
      </footer>
      <AppTabs placement="bottom" />
    </div>
    </ToastProvider>
    </BadgeProvider>
  );
}
