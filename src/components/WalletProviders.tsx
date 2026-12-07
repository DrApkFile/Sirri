"use client";
// Wallets are found through Wallet Standard (Phantom, Solflare, Backpack...), so no
// per-wallet adapters are bundled. The endpoint is Sirri's own RPC proxy.
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";

export function WalletProviders({ children }: { children: ReactNode }) {
  const endpoint = useMemo(() => (typeof window === "undefined" ? "http://localhost:3000/api/solana/rpc" : `${window.location.origin}/api/solana/rpc`), []);
  return (
    <ConnectionProvider endpoint={endpoint} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={[]} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
