// Lets the app's browser-side code run unchanged in Node for the demo seed: `window.location.origin`
// is the Sirri server the seed talks to, `localStorage` lives in memory for this process, and a
// relative `/api/...` fetch goes to that server, as it would from a page there. Install it before
// importing any app module. Wallets are local keypairs behind the wallet adapter's interface.
import { ed25519 } from "@noble/curves/ed25519.js";
import { Keypair, VersionedTransaction } from "@solana/web3.js";

export function installBrowserShim(origin: string): void {
  const url = new URL(origin);
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") throw new Error(`origin must be a bare origin like https://host, not ${origin}`);
  const data = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    clear: () => data.clear(),
    get length() {
      return data.size;
    },
  };
  const g = globalThis as unknown as Record<string, unknown>;
  g.localStorage = localStorage;
  g.window = { location: { origin: url.origin, href: `${url.origin}/`, hash: "" }, localStorage };
  const realFetch = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(typeof input === "string" && input.startsWith("/") ? `${url.origin}${input}` : input, init)) as typeof fetch;
}

export interface KeyWallet {
  readonly keypair: Keypair;
  readonly address: string;
  readonly signMessage: (message: Uint8Array) => Promise<Uint8Array>;
  readonly signTransaction: (tx: VersionedTransaction) => Promise<VersionedTransaction>;
}

/** A local keypair with the wallet adapter's two signing calls: sign a message, sign a transaction (adding its signature only). */
export function keyWallet(keypair: Keypair): KeyWallet {
  return {
    keypair,
    address: keypair.publicKey.toBase58(),
    signMessage: async (message) => ed25519.sign(message, keypair.secretKey.slice(0, 32)),
    signTransaction: async (tx) => {
      tx.sign([keypair]);
      return tx;
    },
  };
}
