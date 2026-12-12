// CoinGecko attribution (https://brand.coingecko.com/resources/attribution-guide, read 12 Dec 2026).
// Two halves:
// (1) the line itself uses one of the guide's own wordings and links where the guide says;
// (2) a sweep of every component and page: any file that shows CoinGecko data carries the line,
//     or is a part drawn only inside a parent that carries it (listed below, and checked).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COINGECKO_ATTRIBUTION_TEXT, COINGECKO_ATTRIBUTION_URL, CoinGeckoAttribution, CoinGeckoLink } from "@/components/CoinGeckoAttribution";

const ROOT = join(__dirname, "..", "..");

// The guide's wordings and where each must link. "Powered by CoinGecko API" is listed for both
// CoinGecko market data and GeckoTerminal on-chain data, which is why Sirri uses it everywhere.
const GUIDE: readonly { text: string; url: string }[] = [
  { text: "Data provided by CoinGecko", url: "https://www.coingecko.com" },
  { text: "Price data by CoinGecko", url: "https://www.coingecko.com" },
  { text: "Source: CoinGecko", url: "https://www.coingecko.com" },
  { text: "Powered by CoinGecko API", url: "https://www.coingecko.com/en/api/" },
];

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (name.endsWith(".tsx") && !name.endsWith(".test.tsx")) out.push(path);
  }
  return out;
}

const UI = [...files(join(ROOT, "src", "components")), ...files(join(ROOT, "src", "app"))].map((path) => ({
  file: relative(ROOT, path),
  text: readFileSync(path, "utf8"),
}));

// What makes a file "show CoinGecko data": it reads a CoinGecko-backed route or parser, or it
// draws a price, a USD value, a chart or a bar result (every price in Sirri is CoinGecko's, C4).
const SHOWS_CG = /@\/lib\/coingecko\/|\/api\/cg|\/api\/research|\/api\/exposure|readBar\(|snap\.prices|formatUsd\(|priceText\(|compactUsd\(|<Sparkline|formatLocal\(|\.usd\b|Usd\b/;
const CARRIES = /CoinGeckoAttribution|CoinGeckoLink/;

// Parts drawn only inside a parent that carries the line, right above or below the data.
const DRAWN_INSIDE: Readonly<Record<string, readonly string[]>> = {
  "src/components/charts/Sparkline.tsx": ["src/components/club/HomeTab.tsx", "src/components/trail/TrailPage.tsx", "src/components/research/TokenCard.tsx"],
  "src/components/research/TokenCard.tsx": ["src/components/research/ResearchFeed.tsx"],
  "src/components/exposure/ExposureTables.tsx": ["src/components/exposure/WalletExposure.tsx"],
  "src/components/trail/BuyBarCard.tsx": ["src/components/trail/TrailPage.tsx"],
  // The OG image is a picture: it can't hold a link, so it prints the wording (checked below).
  "src/app/(app)/trail/[mint]/opengraph-image.tsx": [],
  // The server routes' helpers render no UI.
};

// Files that only compute values and hand them to a child that shows them with the line.
const HANDS_TO: Readonly<Record<string, readonly string[]>> = {
  "src/components/club/ClubPage.tsx": ["src/components/club/HomeTab.tsx", "src/components/club/CashOutFlow.tsx"],
  "src/components/club/MembersTab.tsx": ["src/components/Shares.tsx"],
};

const textOf = (file: string): string => {
  const hit = UI.find((f) => f.file === file);
  if (hit === undefined) throw new Error(`missing ${file}`);
  return hit.text;
};
const nameOf = (file: string): string => file.replace(/^.*\//, "").replace(/\.tsx$/, "");
/** A file carries the line itself, or is a listed part whose every parent carries it. */
const covered = (file: string): boolean => {
  if (CARRIES.test(textOf(file))) return true;
  const parents = DRAWN_INSIDE[file];
  return parents !== undefined && parents.length > 0 && parents.every(covered);
};

describe("CoinGecko attribution line", () => {
  it("uses one of the guide's wordings with the guide's link", () => {
    const rule = GUIDE.find((g) => g.text.toLowerCase() === COINGECKO_ATTRIBUTION_TEXT.toLowerCase());
    expect(rule).toBeDefined();
    expect(COINGECKO_ATTRIBUTION_URL.startsWith(rule?.url ?? "-")).toBe(true);
    // Only the guide's optional referral tag may follow the link.
    expect(COINGECKO_ATTRIBUTION_URL.slice((rule?.url ?? "").length)).toMatch(/^(\?utm_source=[a-z]+&utm_medium=referral)?$/);
  });

  it("renders as a visible link that opens CoinGecko", () => {
    const html = renderToStaticMarkup(createElement(CoinGeckoAttribution, { pricedAtSec: 1_765_500_000 }));
    expect(html).toContain(`>${COINGECKO_ATTRIBUTION_TEXT}</a>`);
    expect(html).toContain(`href="${COINGECKO_ATTRIBUTION_URL.replace(/&/g, "&amp;")}"`);
    expect(html).toContain('class="attribution"');
    const link = renderToStaticMarkup(createElement(CoinGeckoLink));
    expect(link).toContain(COINGECKO_ATTRIBUTION_TEXT);
  });

  it("never claims a partnership or endorsement (the guide's don'ts)", () => {
    const banned = /partner(ed|ship)? with coingecko|in collaboration with coingecko|official data partner|coingecko recommends|endorsed by coingecko|together with coingecko|backed by coingecko/i;
    const offenders = UI.filter((f) => banned.test(f.text)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });
});

describe("every screen that shows CoinGecko data carries the line", () => {
  it("sweeps the UI", () => {
    expect(UI.length).toBeGreaterThan(60);
    expect(UI.filter((f) => SHOWS_CG.test(f.text)).length).toBeGreaterThan(15);
  });

  it("each file that shows CoinGecko data carries it, or is drawn only inside one that does", () => {
    const missing = UI.filter((f) => SHOWS_CG.test(f.text) && !CARRIES.test(f.text) && !(f.file in DRAWN_INSIDE) && !(f.file in HANDS_TO)).map((f) => f.file);
    expect(missing).toEqual([]);
  });

  it("each listed part really is drawn by its parents, and they carry the line", () => {
    for (const [part, parents] of Object.entries(DRAWN_INSIDE)) {
      for (const parent of parents) {
        const text = textOf(parent);
        expect(covered(parent), `${parent} carries the line`).toBe(true);
        expect(text.includes(nameOf(part)), `${parent} draws ${part}`).toBe(true);
      }
    }
  });

  it("files that only compute values hand them to children that carry the line", () => {
    for (const [file, children] of Object.entries(HANDS_TO)) {
      for (const child of children) {
        expect(covered(child), `${child} carries the line`).toBe(true);
        expect(textOf(file).includes(`<${nameOf(child)}`) || textOf(file).includes(nameOf(child)), `${file} hands to ${child}`).toBe(true);
      }
    }
  });

  it("the trail's share image prints the wording", () => {
    expect(textOf("src/app/(app)/trail/[mint]/opengraph-image.tsx")).toContain(COINGECKO_ATTRIBUTION_TEXT);
  });

  it("the app and landing footers carry it", () => {
    expect(textOf("src/app/(app)/layout.tsx")).toMatch(CARRIES);
    expect(textOf("src/app/(site)/page.tsx")).toMatch(CARRIES);
  });
});
