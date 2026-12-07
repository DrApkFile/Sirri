// Required by CoinGecko's attribution guide wherever its data is shown:
// https://brand.coingecko.com/resources/attribution-guide
export function CoinGeckoAttribution({ pricedAtSec }: { pricedAtSec?: number }) {
  return (
    <p className="attribution">
      Prices by{" "}
      <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        CoinGecko
      </a>
      {pricedAtSec === undefined ? null : <> · {new Date(pricedAtSec * 1000).toLocaleTimeString()}</>}
    </p>
  );
}
