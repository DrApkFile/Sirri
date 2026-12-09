"use client";
// A token's trail: what CoinGecko's onchain data shows about it, as facts in plain words. The
// biggest drop in 30 days as a dated timeline, the charts, the token's details, its biggest
// holders and CoinGecko's biggest sellers. Addresses are shortened, unlabelled and link to
// Solscan; nothing here calls a wallet anything or guesses why something happened.
import { useEffect, useState } from "react";
import { BuyBarCard } from "./BuyBarCard";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import { Sparkline } from "@/components/charts/Sparkline";
import { isSolanaAddress } from "@/lib/trail/mint";
import { coingeckoKnows, type Known } from "@/lib/trail/lookup";
import { loadTrail, type Trail } from "@/lib/trail/load";
import { mainnetAccount, mainnetToken, shortAddress } from "@/lib/trail/links";
import { dollars, when } from "@/core/trail";
import type { Authority } from "@/lib/coingecko/trail";

export const TRAIL_HEADER = "Every token leaves a trail on chain. This is what CoinGecko's data shows.";

function Addr({ address }: { address: string }) {
  return (
    <a className="addr" href={mainnetAccount(address)} target="_blank" rel="noreferrer">
      {shortAddress(address)}
    </a>
  );
}

const authorityText = (a: Authority | undefined, yes: string) => (a === "yes" ? yes : a === "no" ? "No" : "—");
const num = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("en-US"));
const pct = (n: number | undefined, digits = 1) => (n === undefined || !Number.isFinite(n) ? "—" : `${n.toFixed(digits)}%`);
const usdText = (text: string | undefined) => (text === undefined ? "—" : dollars(Number(text)));

export function TrailPage({ mint }: { mint: string }) {
  const valid = isSolanaAddress(mint);
  const [known, setKnown] = useState<Known | "loading">("loading");
  const [trail, setTrail] = useState<Trail | "loading">("loading");

  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    void coingeckoKnows(mint).then((k) => {
      if (cancelled) return;
      setKnown(k);
      if (k.kind === "known") void loadTrail(mint).then((t) => !cancelled && setTrail(t));
    });
    return () => {
      cancelled = true;
    };
  }, [mint, valid]);

  if (!valid) {
    return (
      <section className="card">
        <h1>Token trail</h1>
        <p className="error">That isn&apos;t a Solana token address.</p>
      </section>
    );
  }
  const title = known !== "loading" && known.kind === "known" ? [known.name, known.symbol === undefined ? undefined : `(${known.symbol})`].filter(Boolean).join(" ") : "Token trail";
  return (
    <div className="trail">
      <h1>{title === "" ? "Token trail" : title}</h1>
      <p className="lede">{TRAIL_HEADER}</p>
      <p className="muted">
        Token{" "}
        <a href={mainnetToken(mint)} target="_blank" rel="noreferrer">
          {shortAddress(mint)}
        </a>{" "}
        on Solana. Times are UTC.
      </p>
      {known === "loading" ? <p className="muted">Asking CoinGecko…</p> : null}
      {known !== "loading" && known.kind === "unknown" ? <p className="error">CoinGecko doesn&apos;t know this token, so there&apos;s no trail to show.</p> : null}
      {known !== "loading" && known.kind === "unreachable" ? <p className="error">Couldn&apos;t reach CoinGecko. Try again in a moment.</p> : null}
      {known !== "loading" && known.kind === "known" ? trail === "loading" ? <p className="muted">Reading CoinGecko&apos;s data…</p> : <TrailBody t={trail} /> : null}
      {known !== "loading" && known.kind === "known" ? <BuyBarCard mint={mint} /> : null}
      <CoinGeckoAttribution />
    </div>
  );
}

function TrailBody({ t }: { t: Trail }) {
  const closes = t.candles?.map((c) => ({ atSec: c.atSec, value: c.close }));
  return (
    <>
      <section className="card">
        <h2>What happened</h2>
        {t.candles === undefined ? (
          <p>Price history: —</p>
        ) : t.major && t.timeline !== undefined ? (
          <ol className="timeline">
            {t.timeline.map((l, i) => (
              <li key={i}>
                <span className="timeline-when">{when(l.atSec)}</span>
                <span>{l.text}</span>
                {l.addresses.length === 0 ? null : (
                  <span className="timeline-addrs">
                    {l.addresses.map((a) => (
                      <Addr key={a} address={a} />
                    ))}
                  </span>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <p>
            No major drop in the last 30 days.
            {t.drop === undefined ? null : ` The biggest fall within a day was ${Math.round(t.drop.pct)}% (${when(t.drop.fromSec)} to ${when(t.drop.toSec)}).`}
          </p>
        )}
      </section>

      <section className="card">
        <h2>Charts</h2>
        <dl className="facts">
          <dt>Price, hourly (last 30 days)</dt>
          <dd>
            <Sparkline points={closes} label="Price" />
          </dd>
          <dt>Holders (last 30 days)</dt>
          <dd>
            <Sparkline points={t.holderChart} label="Holders" />
          </dd>
        </dl>
      </section>

      <section className="card">
        <h2>The token</h2>
        <dl className="facts">
          <dt>Can more be created (mint authority)?</dt>
          <dd>{authorityText(t.info?.mintAuthority, "Yes")}</dd>
          <dt>Can holders&apos; tokens be frozen (freeze authority)?</dt>
          <dd>{authorityText(t.info?.freezeAuthority, "Yes")}</dd>
          <dt>Developer&apos;s holding</dt>
          <dd>
            {pct(t.info?.developerHoldingPct)}
            {t.info?.developerAddress === undefined ? null : (
              <>
                {" "}
                (<Addr address={t.info.developerAddress} />)
              </>
            )}
          </dd>
          <dt>Holders</dt>
          <dd>{num(t.info?.holders)}</dd>
          <dt>10 largest holders own</dt>
          <dd>{pct(t.info?.top10Pct)}</dd>
          <dt>This token&apos;s side of all its pools</dt>
          <dd>{usdText(t.pools?.totalReserveUsd)}</dd>
          <dt>Main pool (both sides)</dt>
          <dd>
            {t.pools?.topPool === undefined ? (
              "—"
            ) : (
              <>
                {t.pools.topPool.name}, {usdText(t.pools.topPool.reserveUsd)} (<Addr address={t.pools.topPool.address} />)
              </>
            )}
          </dd>
        </dl>
      </section>

      <section className="card">
        <h2>Largest holders</h2>
        {t.holders === undefined || t.holders.length === 0 ? (
          <p>—</p>
        ) : (
          <ol className="addr-list">
            {t.holders.map((h) => (
              <li key={h.address}>
                <Addr address={h.address} /> <span>{pct(Number(h.percentage), 2)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card">
        <h2>Biggest sellers, all time</h2>
        <p className="muted">CoinGecko&apos;s top traders by dollars sold.</p>
        {t.topSellers === undefined || t.topSellers.length === 0 ? (
          <p>—</p>
        ) : (
          <ol className="addr-list">
            {t.topSellers.map((s) => (
              <li key={s.address}>
                <Addr address={s.address} />{" "}
                <span>
                  sold {s.soldUsd === undefined ? "—" : dollars(s.soldUsd)}, bought {s.boughtUsd === undefined ? "—" : dollars(s.boughtUsd)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
