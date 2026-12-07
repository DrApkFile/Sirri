"use client";
// The wallet button renders differently on server and client; mount it client-side only.
import dynamic from "next/dynamic";

export const ConnectButton = dynamic(async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton, {
  ssr: false,
  loading: () => <span className="muted">Wallet…</span>,
});
