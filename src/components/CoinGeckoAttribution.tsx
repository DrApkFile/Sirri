// CoinGecko's attribution guide (https://brand.coingecko.com/resources/attribution-guide, read
// 12 Dec 2026) asks for one of its own wordings, linked, shown close to the data. "Powered by
// CoinGecko API" linking to the API page is the one wording it lists for both market data and
// GeckoTerminal's on-chain data, and Sirri shows both, so every screen uses it. The UTM tag is the
// guide's optional referral tag. tests/adversarial/attribution.test.ts checks the wording, the link
// and that every component showing CoinGecko data carries this line (or sits under one that does).
export const COINGECKO_ATTRIBUTION_TEXT = "Powered by CoinGecko API";
export const COINGECKO_ATTRIBUTION_URL = "https://www.coingecko.com/en/api/?utm_source=sirri&utm_medium=referral";

export function CoinGeckoLink() {
  return (
    <a href={COINGECKO_ATTRIBUTION_URL} target="_blank" rel="noreferrer">
      {COINGECKO_ATTRIBUTION_TEXT}
    </a>
  );
}

export function CoinGeckoAttribution({ pricedAtSec }: { pricedAtSec?: number }) {
  return (
    <p className="attribution">
      <CoinGeckoLink />
      {pricedAtSec === undefined ? null : <> · read {new Date(pricedAtSec * 1000).toLocaleTimeString()}</>}
    </p>
  );
}
