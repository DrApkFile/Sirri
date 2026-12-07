"use client";
// Dev only (see src/app/dev/wallet-signing/page.tsx): asks the connected wallet to sign
// memo transactions in the shapes atomic settlement could use, and reports what came back.
// The wallet is called exactly as club creation calls it (src/lib/solana/browser.ts): the
// adapter's signTransaction on a web3.js VersionedTransaction, no `chain` argument. The
// server builds each test on a real devnet blockhash; where another key signs, that key is
// the dealer (funded). Only the "payer-first" row is ever sent, and only on a button press.
import { useRef, useState } from "react";
import { Buffer } from "buffer";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { address, getTransactionDecoder, type Address, type Transaction } from "@solana/kit";
import { apiFetch } from "@/lib/club/apiFetch";
import { browserConnection } from "@/lib/solana/browser";
import { solscanTx } from "@/lib/network";
import { inspectSigned, MEMO_PROGRAM, type SigningReport, type TestRole, type TestVersion } from "@/lib/solana/walletSigningCheck";

type Cell =
  | { state: "idle" }
  | { state: "busy" }
  | { state: "done"; report: SigningReport; signed: Uint8Array; id: string | null }
  | { state: "timeout" }
  | { state: "error"; error: string };
interface Row {
  readonly cell: Cell;
  readonly preSim?: string;
  readonly postSim?: string;
  readonly cosign?: string;
  readonly cosignOk?: boolean;
  readonly send?: { text: string; signature?: string };
}

const WALLET_TIMEOUT_MS = 60_000;

type Case = { version: TestVersion; role: TestRole | "control"; label: string };
const CASES: readonly Case[] = [
  { version: 0, role: "control", label: "Control: v0 built in the browser exactly as club creation builds it (web3.js, wallet pays, no other signer)" },
  { version: 0, role: "payer", label: "v0 + ComputeBudget, wallet pays (server-built)" },
  { version: 0, role: "cosigner", label: "v0 + ComputeBudget, co-signer after a fee payer (option b, as T9 settlement)" },
  { version: 0, role: "payer-cosigned", label: "v0, wallet is fee payer, another key already signed (T9b shape, option c)" },
  { version: 0, role: "payer-first", label: "v0, wallet signs FIRST as fee payer, server co-signs after (flipped order)" },
  { version: 1, role: "payer", label: "v1, wallet pays (expected to fail before the wallet: web3.js 1.99 can't serialize v1)" },
  { version: 1, role: "cosigner", label: "v1, co-signer after a fee payer (option a; same expectation)" },
];
const key = (c: Case) => `${c.version}-${c.role}`;

const toB64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await apiFetch("/api/solana/rpc", { method: "POST", json: { jsonrpc: "2.0", id: 1, method, params } }, []);
  const body = (await res.json()) as { result?: T; error?: unknown };
  if (body.error !== undefined || body.result === undefined) throw new Error(`${method}: ${JSON.stringify(body.error ?? body)}`);
  return body.result;
}

/** The test transaction's wire bytes: built in the browser for the control row, by the server otherwise. */
async function fetchTest(c: Case, wallet: PublicKey): Promise<{ wire: Uint8Array; id: string | null }> {
  if (c.role === "control") {
    // Exactly signAndSend's build (src/lib/solana/browser.ts), with a memo instead of the club's instructions.
    const connection = browserConnection(window.location.origin);
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const instruction = new TransactionInstruction({
      programId: new PublicKey(MEMO_PROGRAM),
      keys: [{ pubkey: wallet, isSigner: true, isWritable: false }],
      data: Buffer.from("sirri wallet signing check (never sent)"),
    });
    const message = new TransactionMessage({ payerKey: wallet, recentBlockhash: blockhash, instructions: [instruction] }).compileToV0Message();
    return { wire: new VersionedTransaction(message).serialize(), id: null };
  }
  const res = await apiFetch("/api/dev/wallet-signing", { method: "POST", json: { version: c.version, role: c.role, wallet: wallet.toBase58() } }, []);
  const body = (await res.json()) as { transaction?: string; id?: string | null; error?: string };
  if (!res.ok || body.transaction === undefined) throw new Error(body.error ?? `HTTP ${res.status}`);
  return { wire: Uint8Array.from(Buffer.from(body.transaction, "base64")), id: body.id ?? null };
}

interface SimResult {
  value: { err: unknown; logs?: string[] | null; unitsConsumed?: number };
}

async function simulate(wire: Uint8Array, sigVerify: boolean): Promise<string> {
  try {
    const r = await rpc<SimResult>("simulateTransaction", [toB64(wire), { encoding: "base64", sigVerify, replaceRecentBlockhash: false, commitment: "confirmed" }]);
    return simText(r.value.err, r.value.unitsConsumed, r.value.logs ?? [], sigVerify);
  } catch (e) {
    return `✗ simulation call failed: ${errorText(e)}`;
  }
}

function simText(err: unknown, units: number | null | undefined, logs: readonly string[], sigVerify: boolean): string {
  const cu = units === undefined || units === null ? "" : `, ${units} CU`;
  if (err === null) return `✓ devnet simulation succeeded${sigVerify ? ", signatures valid" : ""}${cu} (not sent)`;
  const tail = logs.slice(-4).join(" | ");
  return `✗ devnet refused: ${JSON.stringify(err)}${cu}${tail === "" ? "" : ` · logs: ${tail}`}`;
}

function errorText(e: unknown): string {
  if (e instanceof Error) {
    // The adapter wraps the wallet's error; show the cause too, it is the useful part.
    const cause = (e as { error?: unknown }).error;
    const inner = cause instanceof Error && cause.message !== e.message ? ` (cause: ${cause.message})` : "";
    return `${e.name}: ${e.message}${inner}`;
  }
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
  const { wallet, publicKey, signTransaction } = useWallet();
  const [rows, setRows] = useState<Record<string, Row>>({});
  // A wallet that answers after the timeout must not overwrite the recorded "timed out".
  const attempt = useRef<Record<string, number>>({});
  const versions = wallet?.adapter.supportedTransactionVersions;

  const patch = (k: string, p: Partial<Row>) => setRows((s) => ({ ...s, [k]: { cell: { state: "idle" }, ...s[k], ...p } }));

  const simulateFirst = async (c: Case) => {
    if (publicKey === null) return;
    patch(key(c), { preSim: "simulating…" });
    try {
      const { wire } = await fetchTest(c, publicKey);
      // The wallet hasn't signed yet, so only the accounts, fee payer and programs are checked.
      patch(key(c), { preSim: await simulate(wire, false) });
    } catch (e) {
      patch(key(c), { preSim: `✗ could not build the test: ${errorText(e)}` });
    }
  };

  const sign = async (c: Case) => {
    if (publicKey === null || signTransaction === undefined) return;
    const k = key(c);
    const n = (attempt.current[k] ?? 0) + 1;
    attempt.current[k] = n;
    const set = (cell: Cell) => {
      if (attempt.current[k] === n) patch(k, { cell });
    };
    set({ state: "busy" });
    patch(k, { postSim: undefined, cosign: undefined, cosignOk: undefined, send: undefined });
    try {
      const me = address(publicKey.toBase58()) as Address;
      const { wire, id } = await fetchTest(c, publicKey);
      const sent = getTransactionDecoder().decode(wire) as Transaction;
      // The club-creation call: adapter signTransaction on a web3.js VersionedTransaction.
      const signedTx = await withTimeout(signTransaction(VersionedTransaction.deserialize(wire)), WALLET_TIMEOUT_MS);
      const signed = signedTx.serialize();
      set({ state: "done", report: await inspectSigned(sent, signed, me), signed, id });
    } catch (e) {
      set(e instanceof WalletTimeout ? { state: "timeout" } : { state: "error", error: errorText(e) });
    }
  };

  const checkSigned = async (c: Case, signed: Uint8Array) => {
    patch(key(c), { postSim: "simulating…" });
    patch(key(c), { postSim: await simulate(signed, true) });
  };

  const cosign = async (c: Case, id: string, signed: Uint8Array) => {
    patch(key(c), { cosign: "server checking and co-signing…", cosignOk: undefined, send: undefined });
    try {
      const res = await apiFetch("/api/dev/wallet-signing/cosign", { method: "POST", json: { id, signed: toB64(signed) } }, []);
      const body = (await res.json()) as {
        error?: string;
        simulation?: { ok: boolean; err: unknown; unitsConsumed: number | null; logTail: string[] };
      };
      if (!res.ok || body.simulation === undefined) return patch(key(c), { cosign: `✗ server refused: ${body.error ?? `HTTP ${res.status}`}`, cosignOk: false });
      const s = body.simulation;
      patch(key(c), {
        cosign: `✓ message matches what the server built, wallet signature valid, dealer signed after. ${simText(s.err, s.unitsConsumed, s.logTail, true)}`,
        cosignOk: s.ok,
      });
    } catch (e) {
      patch(key(c), { cosign: `✗ co-sign call failed: ${errorText(e)}`, cosignOk: false });
    }
  };

  const send = async (c: Case, id: string) => {
    patch(key(c), { send: { text: "sending and waiting for devnet…" } });
    try {
      const res = await apiFetch("/api/dev/wallet-signing/send", { method: "POST", json: { id } }, []);
      const body = (await res.json()) as { outcome?: string; signature?: string; error?: string };
      const text =
        body.outcome === "landed"
          ? "✓ landed on devnet"
          : body.outcome === "failed"
            ? `✗ failed on chain: ${body.error ?? ""}`
            : body.outcome === "unknown"
              ? "? not seen before the blockhash expired: check Solscan, don't resend"
              : `✗ ${body.error ?? `HTTP ${res.status}`}`;
      patch(key(c), { send: { text, ...(body.signature === undefined ? {} : { signature: body.signature }) } });
    } catch (e) {
      patch(key(c), { send: { text: `✗ send call failed: ${errorText(e)}` } });
    }
  };

  if (wallet === null || publicKey === null) return <p className="card">Connect Phantom or Solflare (top right), on devnet.</p>;
  return (
    <>
      <div className="card">
        <p>
          <strong>{wallet.adapter.name}</strong> · {publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)}
        </p>
        <p className="muted">
          Signing path: wallet adapter <code>signTransaction</code> on a web3.js <code>VersionedTransaction</code>, exactly as club creation. Adapter
          supports versions: {versions === undefined || versions === null ? "legacy only" : [...versions].map(String).join(", ")}
          {signTransaction === undefined ? " · this wallet offers no signTransaction" : ""}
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
              <button className="btn secondary" onClick={() => void simulateFirst(c)}>
                Simulate first
              </button>
              <button className="btn" disabled={signTransaction === undefined || cell.state === "busy"} onClick={() => void sign(c)}>
                {cell.state === "busy" ? "Waiting for the wallet (60 s)…" : "Ask the wallet to sign"}
              </button>
            </div>
            {row.preSim !== undefined ? <p style={{ wordBreak: "break-word" }}>Before signing: {row.preSim}</p> : null}
            {cell.state === "timeout" ? <p>✗ timed out (no answer from the wallet in 60 s)</p> : null}
            {cell.state === "error" ? (
              <p>
                ✗ Wallet refused or failed: <code style={{ wordBreak: "break-all" }}>{cell.error}</code>
              </p>
            ) : null}
            {cell.state === "done" ? (
              <>
                <p>{cell.report.ok ? "✓ Signed and left the message unchanged: usable for settlement." : "✗ Not usable for settlement as is (see below)."}</p>
                <pre style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{JSON.stringify(cell.report, null, 2)}</pre>
                {c.role === "payer-first" && cell.id !== null ? (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button className="btn secondary" onClick={() => void cosign(c, cell.id!, cell.signed)}>
                      Server: check, co-sign, simulate (not sent)
                    </button>
                    <button className="btn" disabled={row.cosignOk !== true || row.send !== undefined} onClick={() => void send(c, cell.id!)}>
                      Send on devnet
                    </button>
                  </div>
                ) : (
                  <button className="btn secondary" onClick={() => void checkSigned(c, cell.signed)}>
                    Check the signatures on devnet (simulate, not sent)
                  </button>
                )}
              </>
            ) : null}
            {row.postSim !== undefined ? <p style={{ wordBreak: "break-word" }}>After signing: {row.postSim}</p> : null}
            {row.cosign !== undefined ? <p style={{ wordBreak: "break-word" }}>Co-sign: {row.cosign}</p> : null}
            {row.send !== undefined ? (
              <p style={{ wordBreak: "break-word" }}>
                Send: {row.send.text}{" "}
                {row.send.signature === undefined ? null : (
                  <a href={solscanTx(row.send.signature)} target="_blank" rel="noreferrer">
                    Solscan
                  </a>
                )}
              </p>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
