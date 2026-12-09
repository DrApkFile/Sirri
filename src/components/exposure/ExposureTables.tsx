// The wallet's public holdings, trades and profit and loss, as CoinGecko reports them. A part
// that didn't load says so; a missing number is "—".
import type { Exposure } from "@/lib/exposure/client";
import { amountText, usdText } from "./usd";

const count = (n: number) => n.toLocaleString("en-US");

export function ExposureTables({ exposure }: { exposure: Exposure }) {
  const { balances, pnl } = exposure;
  return (
    <>
      <h3>What it holds</h3>
      {balances === null ? (
        <p className="muted">CoinGecko&apos;s holdings for this wallet didn&apos;t load: —</p>
      ) : (
        <>
          <p className="big-value">{usdText(balances.totalValueUsd)}</p>
          <p className="muted">
            in {balances.totalHoldings === null ? "—" : count(balances.totalHoldings)} tokens on Solana{balances.holdings.length > 0 ? ". The biggest:" : "."}
          </p>
          {balances.holdings.length === 0 ? null : (
            <table>
              <thead>
                <tr>
                  <th>Token</th>
                  <th className="num">Amount</th>
                  <th className="num">Value</th>
                </tr>
              </thead>
              <tbody>
                {balances.holdings.map((h) => (
                  <tr key={h.address}>
                    <td>{h.symbol}</td>
                    <td className="num">{amountText(h.amount)}</td>
                    <td className="num">{usdText(h.valueUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      <h3>What it traded, and whether it made money</h3>
      {pnl === null ? (
        <p className="muted">CoinGecko&apos;s profit and loss for this wallet didn&apos;t load: —</p>
      ) : (
        <>
          <table>
            <tbody>
              <tr>
                <td>Profit or loss on sales</td>
                <td className="num">{usdText(pnl.realizedUsd, true)}</td>
              </tr>
              <tr>
                <td>Gain or loss on what it still holds</td>
                <td className="num">{usdText(pnl.unrealizedUsd, true)}</td>
              </tr>
              <tr>
                <td>Tokens traded</td>
                <td className="num">{pnl.tokensTraded === null ? "—" : count(pnl.tokensTraded)}</td>
              </tr>
            </tbody>
          </table>
          {pnl.tokens.length === 0 ? (
            <p className="muted">No trades found on Solana.</p>
          ) : (
            <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Token</th>
                  <th className="num">Buys / sells</th>
                  <th className="num">Bought</th>
                  <th className="num">Sold</th>
                  <th className="num">Profit on sales</th>
                </tr>
              </thead>
              <tbody>
                {pnl.tokens.map((t) => (
                  <tr key={t.address}>
                    <td>{t.symbol}</td>
                    <td className="num">
                      {count(t.buys)} / {count(t.sells)}
                    </td>
                    <td className="num">{usdText(t.boughtUsd)}</td>
                    <td className="num">{usdText(t.soldUsd)}</td>
                    <td className="num">{usdText(t.realizedUsd, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
