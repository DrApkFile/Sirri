"use client";
// Dev only (see src/app/dev/wallet-signing/page.tsx): asks the connected wallet to sign
// memo transactions in the shapes atomic settlement could use, and reports what came back.
// Nothing is sent. "Simulate" asks devnet to check the signature without landing anything.
import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import type { StandardWalletAdapter } from "@solana/wallet-adapter-base";
import { address, generateKeyPair, getBase64EncodedWireTransaction, getTransactionDecoder, type Address, type Blockhash, type Transaction } from "@solana/kit";
import { apiFetch } from "@/lib/club/apiFetch";
import { buildSigningTest, encodeWire, inspectSigned, type SigningReport, type TestRole, type TestVersion } from "@/lib/solana/walletSigningCheck";

interface SignFeature {
  readonly supportedTransactionVersions: readonly (string | number)[];
  readonly signTransaction: (input: { account: unknown; transaction: Uint8Array; chain?: string }) => Promise<readonly { signedTransaction: Uint8Array }[]>;
}
type Cell = { state: "idle" } | { state: "busy" } | { state: "done"; report: SigningReport; signed: Uint8Array; simulation?: string } | { state: "error"; error: string };

const CASES: readonly { version: TestVersion; role: TestRole; label: string }[] = [
  { version: 1, role: "cosigner", label: "v1, co-signer after a fee payer (option a, as settlement)" },
  { version: 1, role: "payer", label: "v1, wallet pays" },
  { version: 0, role: "cosigner", label: "v0 + ComputeBudget, co-signer (option b, as settlement)" },
  { version: 0, role: "payer", label: "v0 + ComputeBudget, wallet pays" },
];
const key = (c: { version: TestVersion; role: TestRole }) => `${c.version}-${c.role}`;

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await apiFetch("/api/solana/rpc", { method: "POST", json: { jsonrpc: "2.0", id: 1, method, params } }, []);
  const body = (await res.json()) as { result?: T; error?: unknown };
  if (body.error !== undefined || body.result === undefined) throw new Error(`${method}: ${JSON.stringify(body.error ?? body)}`);
  return body.result;
}

function errorText(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return JSON.stringify(e);
}

export function WalletSigningCheck() {
  const { wallet, publicKey } = useWallet();
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const adapter = wallet?.adapter;
  const standard = adapter !== undefined && "standard" in adapter && adapter.standard === true ? (adapter as StandardWalletAdapter).wallet : undefined;
  const feature = (standard?.features as Record<string, unknown> | undefined)?.["solana:signTransaction"] as SignFeature | undefined;
  const account = standard?.accounts.find((a) => publicKey !== null && a.address === publicKey.toBase58());

  const run = async (c: (typeof CASES)[number]) => {
    if (feature === undefined || account === undefined) return;
    setCells((s) => ({ ...s, [key(c)]: { state: "busy" } }));
    try {
      const me = address(account.address) as Address;
      const lh = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
      const lifetime = { blockhash: lh.value.blockhash as Blockhash, lastValidBlockHeight: BigInt(lh.value.lastValidBlockHeight) };
      // A throwaway key stands in for the dealer: it pays and signs first, as in settlement.
      const sent = await buildSigningTest(c.version, c.role, me, lifetime, c.role === "cosigner" ? await generateKeyPair() : undefined);
      const [out] = await feature.signTransaction({ account, transaction: encodeWire(sent), chain: "solana:devnet" });
      if (out === undefined) throw new Error("wallet returned no transaction");
      const report = await inspectSigned(sent, out.signedTransaction, me);
      setCells((s) => ({ ...s, [key(c)]: { state: "done", report, signed: out.signedTransaction } }));
    } catch (e) {
      setCells((s) => ({ ...s, [key(c)]: { state: "error", error: errorText(e) } }));
    }
  };

  const simulate = async (c: (typeof CASES)[number], signed: Uint8Array) => {
    let simulation: string;
    try {
      const tx = getTransactionDecoder().decode(signed) as Transaction;
      const r = await rpc<{ value: { err: unknown; logs?: string[] } }>("simulateTransaction", [
        getBase64EncodedWireTransaction(tx),
        { encoding: "base64", sigVerify: true, replaceRecentBlockhash: false, commitment: "confirmed" },
      ]);
      simulation = r.value.err === null ? "devnet accepts it: signatures valid, simulation succeeded (not sent)" : `devnet refused: ${JSON.stringify(r.value.err)}`;
    } catch (e) {
      simulation = `devnet refused: ${errorText(e)}`;
    }
    setCells((s) => {
      const cur = s[key(c)];
      return cur?.state === "done" ? { ...s, [key(c)]: { ...cur, simulation } } : s;
    });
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
      </div>
      {CASES.map((c) => {
        const cell = cells[key(c)] ?? { state: "idle" };
        return (
          <div className="card" key={key(c)}>
            <p>
              <strong>{c.label}</strong>
            </p>
            <button className="btn" disabled={feature === undefined || account === undefined || cell.state === "busy"} onClick={() => void run(c)}>
              {cell.state === "busy" ? "Waiting for the wallet…" : "Ask the wallet to sign"}
            </button>
            {cell.state === "error" ? <p>✗ Wallet refused or failed: <code style={{ wordBreak: "break-all" }}>{cell.error}</code></p> : null}
            {cell.state === "done" ? (
              <>
                <p>{cell.report.ok ? "✓ Signed and left the message unchanged: usable for settlement." : "✗ Not usable for settlement as is (see below)."}</p>
                <pre style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{JSON.stringify(cell.report, null, 2)}</pre>
                {c.role === "payer" ? (
                  <button className="btn secondary" onClick={() => void simulate(c, cell.signed)}>
                    Check the signature on devnet (simulate, not sent)
                  </button>
                ) : (
                  <p className="muted">Co-signer cases aren&apos;t simulated: the throwaway fee payer has no devnet SOL.</p>
                )}
                {cell.simulation !== undefined ? <p>{cell.simulation}</p> : null}
              </>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
