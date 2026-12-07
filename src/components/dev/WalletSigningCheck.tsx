"use client";
// Dev only (see src/app/dev/wallet-signing/page.tsx): asks the connected wallet to sign
// memo transactions in the shapes atomic settlement could use, and reports what came back.
// The server builds each one on a real devnet blockhash; where another key signs first, that
// key is the dealer (funded), so the wallet's own simulation can complete. Nothing is sent.
import { useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { StandardWalletAdapter } from "@solana/wallet-adapter-base";
import { address, getBase64EncodedWireTransaction, getTransactionDecoder, type Address, type Transaction } from "@solana/kit";
import { apiFetch } from "@/lib/club/apiFetch";
import { inspectSigned, type SigningReport, type TestRole, type TestVersion } from "@/lib/solana/walletSigningCheck";

interface SignFeature {
  readonly supportedTransactionVersions: readonly (string | number)[];
  readonly signTransaction: (input: { account: unknown; transaction: Uint8Array; chain?: string }) => Promise<readonly { signedTransaction: Uint8Array }[]>;
}
type Cell =
  | { state: "idle" }
  | { state: "busy" }
  | { state: "done"; report: SigningReport; signed: Uint8Array }
  | { state: "timeout" }
  | { state: "error"; error: string };
interface Row {
  readonly cell: Cell;
  readonly preSim?: string;
  readonly postSim?: string;
}

const WALLET_TIMEOUT_MS = 60_000;

const CASES: readonly { version: TestVersion; role: TestRole; label: string }[] = [
  { version: 1, role: "cosigner", label: "v1, co-signer after a fee payer (option a, as T9 settlement)" },
  { version: 1, role: "payer", label: "v1, wallet pays" },
  { version: 0, role: "cosigner", label: "v0 + ComputeBudget, co-signer after a fee payer (option b, as T9 settlement)" },
  { version: 0, role: "payer", label: "v0 + ComputeBudget, wallet pays" },
  { version: 0, role: "payer-cosigned", label: "v0, wallet is fee payer, another key already signed (T9b shape)" },
];
const key = (c: { version: TestVersion; role: TestRole }) => `${c.version}-${c.role}`;

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await apiFetch("/api/solana/rpc", { method: "POST", json: { jsonrpc: "2.0", id: 1, method, params } }, []);
  const body = (await res.json()) as { result?: T; error?: unknown };
  if (body.error !== undefined || body.result === undefined) throw new Error(`${method}: ${JSON.stringify(body.error ?? body)}`);
  return body.result;
}

/** The server-built test transaction (real blockhash; the dealer has signed where the role needs another signer). */
async function fetchTest(c: (typeof CASES)[number], wallet: string): Promise<{ tx: Transaction; wire: Uint8Array; otherSigner: string | null }> {
  const res = await apiFetch("/api/dev/wallet-signing", { method: "POST", json: { version: c.version, role: c.role, wallet } }, []);
  const body = (await res.json()) as { transaction?: string; otherSigner?: string | null; error?: string };
  if (!res.ok || body.transaction === undefined) throw new Error(body.error ?? `HTTP ${res.status}`);
  const wire = Uint8Array.from(atob(body.transaction), (ch) => ch.charCodeAt(0));
  return { tx: getTransactionDecoder().decode(wire) as Transaction, wire, otherSigner: body.otherSigner ?? null };
}

interface SimResult {
  value: { err: unknown; logs?: string[] | null; unitsConsumed?: number };
}

async function simulate(tx: Transaction, sigVerify: boolean): Promise<string> {
  try {
    const r = await rpc<SimResult>("simulateTransaction", [
      getBase64EncodedWireTransaction(tx),
      { encoding: "base64", sigVerify, replaceRecentBlockhash: false, commitment: "confirmed" },
    ]);
    const cu = r.value.unitsConsumed === undefined ? "" : `, ${r.value.unitsConsumed} CU`;
    if (r.value.err === null) return `✓ devnet simulation succeeded${sigVerify ? ", signatures valid" : ""}${cu} (not sent)`;
    const tail = (r.value.logs ?? []).slice(-4).join(" | ");
    return `✗ devnet refused: ${JSON.stringify(r.value.err)}${cu}${tail === "" ? "" : ` · logs: ${tail}`}`;
  } catch (e) {
    return `✗ simulation call failed: ${errorText(e)}`;
  }
}

function errorText(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return JSON.stringify(e);
}

class WalletTimeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new WalletTimeout()), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error(JSON.stringify(e)));
      },
    );
  });
}

export function WalletSigningCheck() {
  const { wallet, publicKey } = useWallet();
  const [rows, setRows] = useState<Record<string, Row>>({});
  // A wallet that answers after the timeout must not overwrite the recorded "timed out".
  const attempt = useRef<Record<string, number>>({});
  const adapter = wallet?.adapter;
  const standard = adapter !== undefined && "standard" in adapter && adapter.standard === true ? (adapter as StandardWalletAdapter).wallet : undefined;
  const feature = (standard?.features as Record<string, unknown> | undefined)?.["solana:signTransaction"] as SignFeature | undefined;
  const account = standard?.accounts.find((a) => publicKey !== null && a.address === publicKey.toBase58());

  const patch = (k: string, p: Partial<Row>) => setRows((s) => ({ ...s, [k]: { cell: { state: "idle" }, ...s[k], ...p } }));

  const simulateFirst = async (c: (typeof CASES)[number]) => {
    if (account === undefined) return;
    patch(key(c), { preSim: "simulating…" });
    try {
      const { tx } = await fetchTest(c, account.address);
      // The wallet hasn't signed yet, so only the accounts, fee payer and programs are checked.
      patch(key(c), { preSim: await simulate(tx, false) });
    } catch (e) {
      patch(key(c), { preSim: `✗ could not build the test: ${errorText(e)}` });
    }
  };

  const sign = async (c: (typeof CASES)[number]) => {
    if (feature === undefined || account === undefined) return;
    const k = key(c);
    const n = (attempt.current[k] ?? 0) + 1;
    attempt.current[k] = n;
    const set = (cell: Cell) => {
      if (attempt.current[k] === n) patch(k, { cell });
    };
    set({ state: "busy" });
    patch(k, { postSim: undefined });
    try {
      const me = address(account.address) as Address;
      const { tx, wire } = await fetchTest(c, account.address);
      const [out] = await withTimeout(feature.signTransaction({ account, transaction: wire, chain: "solana:devnet" }), WALLET_TIMEOUT_MS);
      if (out === undefined) throw new Error("wallet returned no transaction");
      set({ state: "done", report: await inspectSigned(tx, out.signedTransaction, me), signed: out.signedTransaction });
    } catch (e) {
      set(e instanceof WalletTimeout ? { state: "timeout" } : { state: "error", error: errorText(e) });
    }
  };

  const checkSigned = async (c: (typeof CASES)[number], signed: Uint8Array) => {
    patch(key(c), { postSim: "simulating…" });
    let tx: Transaction;
    try {
      tx = getTransactionDecoder().decode(signed) as Transaction;
    } catch (e) {
      patch(key(c), { postSim: `✗ returned bytes don't decode: ${errorText(e)}` });
      return;
    }
    patch(key(c), { postSim: await simulate(tx, true) });
  };

  if (wallet === null || publicKey === null) return <p className="card">Connect Phantom or Solflare (top right), on devnet.</p>;
  return (
    <>
      <div className="card">
        <p>
          <strong>{wallet.adapter.name}</strong> · {publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)}
        </p>
        <p className="muted">
          Declares <code>solana:signTransaction</code> versions:{" "}
          {feature === undefined ? "— (no Wallet Standard signTransaction feature)" : feature.supportedTransactionVersions.map(String).join(", ")}
        </p>
        <p className="muted">The other signer, where there is one, is the dealer&apos;s devnet key (funded). Your wallet needs a little devnet SOL for the rows where it pays.</p>
      </div>
      {CASES.map((c) => {
        const row = rows[key(c)] ?? { cell: { state: "idle" } };
        const cell = row.cell;
        return (
          <div className="card" key={key(c)}>
            <p>
              <strong>{c.label}</strong>
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button className="btn secondary" disabled={account === undefined} onClick={() => void simulateFirst(c)}>
                Simulate first
              </button>
              <button className="btn" disabled={feature === undefined || account === undefined || cell.state === "busy"} onClick={() => void sign(c)}>
                {cell.state === "busy" ? "Waiting for the wallet (60 s)…" : "Ask the wallet to sign"}
              </button>
            </div>
            {row.preSim !== undefined ? <p style={{ wordBreak: "break-word" }}>Before signing: {row.preSim}</p> : null}
            {cell.state === "timeout" ? <p>✗ timed out (no answer from the wallet in 60 s)</p> : null}
            {cell.state === "error" ? <p>✗ Wallet refused or failed: <code style={{ wordBreak: "break-all" }}>{cell.error}</code></p> : null}
            {cell.state === "done" ? (
              <>
                <p>{cell.report.ok ? "✓ Signed and left the message unchanged: usable for settlement." : "✗ Not usable for settlement as is (see below)."}</p>
                <pre style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{JSON.stringify(cell.report, null, 2)}</pre>
                <button className="btn secondary" onClick={() => void checkSigned(c, cell.signed)}>
                  Check the signatures on devnet (simulate, not sent)
                </button>
              </>
            ) : null}
            {row.postSim !== undefined ? <p style={{ wordBreak: "break-word" }}>After signing: {row.postSim}</p> : null}
          </div>
        );
      })}
    </>
  );
}
