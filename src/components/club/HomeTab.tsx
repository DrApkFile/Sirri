"use client";
// The club's Home tab: what the club is worth (decrypted in this browser and valued with
// CoinGecko prices), what it holds, the member's own share, and the three actions.
import { formatUsd } from "@/core/money";
import type { Nav } from "@/core/nav";
import { sharesOf } from "@/core/shares";
import type { LedgerLoad } from "@/lib/club/ledgerClient";
import { formatAmount, labelFor, type ClubSnapshot } from "@/lib/club/snapshot";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { LocalAmount } from "@/components/LocalCurrency";

export type ClubAction = "add" | "buy" | "cashout";

const percent = (bps: bigint) => `${bps / 100n}.${(bps % 100n).toString().padStart(2, "0")}%`;

export interface OpenCashOut {
  readonly amountBase: bigint;
  readonly decimals: number;
  readonly transactionIndex: bigint;
}

export function HomeTab({ snap, nav, ledger, me, open, owed, onAction }: { snap: ClubSnapshot; nav: Nav; ledger: LedgerLoad; me: string | undefined; open: OpenCashOut | undefined; owed: bigint | undefined; onAction: (a: ClubAction) => void }) {
  return (
    <>
      <section className="card">
        <h2 className="label">Club value</h2>
        <p className="big-value">{nav.kind === "complete" ? formatUsd(nav.navMicroUsd) : `${formatUsd(nav.partialMicroUsd)} + unpriced`}</p>
        {nav.kind === "complete" ? (
          <p className="no-margin">
            <LocalAmount microUsd={nav.navMicroUsd} />
          </p>
        ) : null}
        {open === undefined ? null : (
          <p className="notice">
            {formatAmount(open.amountBase, open.decimals)} SOL{owed === undefined ? "" : ` (${formatUsd(owed)})`} is owed to cash-out #{open.transactionIndex.toString()} and left out of this value. It stays in the club&apos;s account until the club pays it out.
          </p>
        )}
        {nav.kind === "incomplete" ? <p className="notice">Some holdings have no fresh price, so adding money is paused until they do.</p> : null}
        <div className="actions" role="group" aria-label="Club actions">
          <button className="btn action" type="button" onClick={() => onAction("add")}>
            Add money
          </button>
          <button className="btn action" type="button" onClick={() => onAction("buy")}>
            Buy
          </button>
          <button className="btn secondary action" type="button" onClick={() => onAction("cashout")}>
            Cash out
          </button>
        </div>
      </section>
      <YourShare ledger={ledger} nav={nav} me={me} />
      <section className="card">
        <h2>Holdings</h2>
        <table>
          <thead>
            <tr>
              <th>Holding</th>
              <th className="num">Amount</th>
              <th className="num">Value</th>
            </tr>
          </thead>
          <tbody>
            {snap.nav.lines.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  Nothing yet. Press &ldquo;Add money&rdquo; to get the club started.
                </td>
              </tr>
            ) : (
              snap.nav.lines.map((line) => (
                <tr key={line.holding.mint}>
                  <td>{labelFor(line.holding.mint)}</td>
                  <td className="num">{formatAmount(line.holding.amountBase, line.holding.decimals)}</td>
                  <td className="num">{line.value.kind === "valued" ? formatUsd(line.value.microUsd) : "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        <CoinGeckoAttribution {...(snap.newestPriceSec === undefined ? {} : { pricedAtSec: snap.newestPriceSec })} />
      </section>
    </>
  );
}

function YourShare({ ledger, nav, me }: { ledger: LedgerLoad; nav: Nav; me: string | undefined }) {
  let body;
  if (me === undefined) body = <p className="muted no-margin">Connect your wallet to see your share.</p>;
  else if (ledger.kind === "loading") body = <p className="muted no-margin">Checking the share records…</p>;
  else if (ledger.kind === "error" || !ledger.ledger.checked.ok) body = <p className="no-margin">— <span className="muted">(the Members tab says why)</span></p>;
  else {
    const mine = sharesOf(ledger.ledger.checked.value, nav).find((s) => s.member === me);
    body =
      mine === undefined ? (
        <p className="muted no-margin">You haven&apos;t added money yet.</p>
      ) : (
        <p className="share-line no-margin">
          <strong>{percent(mine.shareBps)}</strong> of the club · {mine.valueMicroUsd === null ? "—" : formatUsd(mine.valueMicroUsd)}
          <LocalAmount microUsd={mine.valueMicroUsd} />
        </p>
      );
  }
  return (
    <section className="card">
      <h2 className="label">Your share</h2>
      {body}
    </section>
  );
}
