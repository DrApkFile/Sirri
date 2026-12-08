// Local currency from CoinGecko's exchange rates: exact BigInt cross rates, fiat only, and
// nothing shown when the reply is off-shape.
import { describe, expect, it } from "vitest";
import { formatLocal, parseFx, toLocalMicro } from "./fx";

// Trimmed from a live /exchange_rates reply, 8 Dec 2026.
const reply = {
  rates: {
    btc: { name: "Bitcoin", unit: "BTC", value: 1, type: "crypto" },
    usd: { name: "US Dollar", unit: "$", value: 46714.312, type: "fiat" },
    ngn: { name: "Nigerian Naira", unit: "₦", value: 63308170.096, type: "fiat" },
    eur: { name: "Euro", unit: "€", value: 42967.73, type: "fiat" },
    xau: { name: "Gold - Troy Ounce", unit: "XAU", value: 11.2, type: "commodity" },
  },
};

describe("local currency (CoinGecko exchange rates)", () => {
  it("lists fiat currencies only, by name", () => {
    expect(parseFx(reply)?.fiat.map((c) => c.code)).toEqual(["eur", "ngn", "usd"]);
  });
  it("converts dollars through BTC exactly: $100 = ₦135,522.00 at these rates", () => {
    const fx = parseFx(reply);
    const ngn = fx?.fiat.find((c) => c.code === "ngn");
    if (fx === undefined || ngn === undefined) throw new Error("no rates");
    const local = toLocalMicro(100_000_000n, fx.usd, ngn);
    // 100 × 63308170.096 / 46714.312 = 135522.000401…
    expect(local).toBe(135_522_000_401n);
    expect(formatLocal(local, ngn)).toBe("₦135,522.00");
  });
  it("is the identity for dollars", () => {
    const fx = parseFx(reply);
    if (fx === undefined) throw new Error("no rates");
    expect(toLocalMicro(1_234_567n, fx.usd, fx.usd)).toBe(1_234_567n);
  });
  it("shows nothing for an off-shape reply or one without dollars", () => {
    expect(parseFx({ rates: { usd: { value: "46714" } } })).toBeUndefined();
    expect(parseFx({ rates: { ngn: reply.rates.ngn } })).toBeUndefined();
  });
});
