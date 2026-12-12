"use client";
// "What strangers can see about your wallet": for the connected wallet only, what CoinGecko's
// public onchain data shows about it on Solana (holdings, trades, profit and loss), then the
// contrast with a Sirri club. The wallet signs a plain message; no address can be typed in.
import { useState } from "react";
import Link from "next/link";
import { useWallet } from "@solana/wallet-adapter-react";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { ConnectButton } from "@/components/ConnectButton";
import { REFUSAL_TEXT } from "@/components/refusalText";
import { REFUSAL_CODES, type RefusalCode } from "@/core/errors";
import { requestExposure, type Exposure } from "@/lib/exposure/client";
import { ExposureTables } from "./ExposureTables";

const shortAddress = (a: string): string => `${a.slice(0, 4)}…${a.slice(-4)}`;
const isCode = (c: unknown): c is RefusalCode => typeof c === "string" && (REFUSAL_CODES as readonly string[]).includes(c);

type State = { kind: "idle" } | { kind: "busy"; step: string } | { kind: "shown"; wallet: string; exposure: Exposure } | { kind: "failed"; message: string };

/** `embedded`: shown as a tab of /community, under that page's own heading. */
export function WalletExposure({ embedded = false }: { embedded?: boolean } = {}) {
  const { publicKey, signMessage } = useWallet();
  const [state, setState] = useState<State>({ kind: "idle" });
  const wallet = publicKey?.toBase58();

  async function look() {
    if (wallet === undefined || signMessage === undefined) return setState({ kind: "failed", message: "Connect a wallet that can sign messages first." });
    setState({ kind: "busy", step: "Sign the message in your wallet. It costs nothing and sends nothing." });
    try {
      const reply = await requestExposure(wallet, async (m) => {
        const sig = await signMessage(m);
        setState({ kind: "busy", step: "Asking CoinGecko what it can see…" });
        return sig;
      });
      if (reply.ok) return setState({ kind: "shown", wallet, exposure: reply.exposure });
      setState({ kind: "failed", message: isCode(reply.code) ? REFUSAL_TEXT[reply.code] : `Sirri's server answered ${reply.status}. Nothing was kept; try again.` });
    } catch (e) {
      setState({ kind: "failed", message: e instanceof Error && /reject/i.test(e.message) ? "You didn't sign, so nothing was looked up." : "Something went wrong. Nothing was looked up." });
    }
  }

  const shown = state.kind === "shown" && state.wallet === wallet ? state : undefined;
  return (
    <>
      <section className="card">
        {embedded ? <h2>What strangers can see about your wallet</h2> : <h1>What strangers can see about your wallet</h1>}
        <p className="lede">
          A Solana wallet is public. Anyone with its address can see what it holds, what it traded and whether it made money. Here is what CoinGecko&apos;s public data shows about yours.
        </p>
        <p className="muted">
          Only the wallet you connect can be checked: it signs a plain message to prove it&apos;s yours, and you can&apos;t type in someone else&apos;s address. This reads Solana&apos;s
          main network (real money), where your wallet has the same address as on the test network. Sirri keeps nothing.
        </p>
        {wallet === undefined ? (
          <ConnectButton />
        ) : (
          <p>
            <button className="btn" type="button" disabled={state.kind === "busy"} onClick={() => void look()}>
              Show me what anyone can see about {shortAddress(wallet)}
            </button>
          </p>
        )}
        {state.kind === "busy" ? <p className="muted">{state.step}</p> : null}
        {state.kind === "failed" ? <p className="error">{state.message}</p> : null}
      </section>
      {shown === undefined ? null : (
        <section className="card">
          <h2>Anyone can see this about {shortAddress(shown.wallet)}</h2>
          <ExposureTables exposure={shown.exposure} />
          <CoinGeckoAttribution pricedAtSec={shown.exposure.readAtSec} />
          <details>
            <summary className="muted">Details</summary>
            <p className="muted mono">Sources: /onchain/wallets/…/balances?networks=solana, /onchain/wallets/…/pnl?networks=solana</p>
          </details>
        </section>
      )}
      <section className="card contrast">
        <h2>Inside a Sirri club, none of this is visible.</h2>
        <p>
          A club&apos;s money sits in a private balance owned by the club&apos;s shared account. Outsiders can see that the club exists and that it trades, but not what it holds or how
          much. Only members, with the key in their invite link, can see the holdings, their share and how the club is doing.
        </p>
        <p>
          <Link className="btn" href="/clubs/new">
            Start a club
          </Link>{" "}
          <Link className="btn secondary" href="/demo">
            See a demo club
          </Link>
        </p>
      </section>
    </>
  );
}
