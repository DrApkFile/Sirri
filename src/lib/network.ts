// The network the whole app runs on. Next inlines NEXT_PUBLIC_* at build time.
export type Network = "devnet" | "mainnet";

export const NETWORK: Network = process.env.NEXT_PUBLIC_SOLANA_RINGS_NETWORK === "mainnet" ? "mainnet" : "devnet";

export function solscanTx(signature: string): string {
  return `https://solscan.io/tx/${signature}${NETWORK === "devnet" ? "?cluster=devnet" : ""}`;
}

export function solscanAccount(address: string): string {
  return `https://solscan.io/account/${address}${NETWORK === "devnet" ? "?cluster=devnet" : ""}`;
}
