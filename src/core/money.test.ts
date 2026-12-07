import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { ceilDiv, formatUsd, parseTokenInput, parseUsdInput, parseUsdPrice, usdPriceText, valueMicroUsd } from "./money";

describe("parseUsdPrice", () => {
  it("parses plain decimals exactly", () => {
    expect(parseUsdPrice("512.34")).toEqual({ ok: true, value: { mantissa: 51234n, exponent: 2 } });
  });
  it("parses exponent notation from tiny JS numbers", () => {
    expect(parseUsdPrice(1.2e-7)).toEqual({ ok: true, value: { mantissa: 12n, exponent: 8 } });
  });
  it("parses large exponent notation without a fraction", () => {
    expect(parseUsdPrice("3e2")).toEqual({ ok: true, value: { mantissa: 300n, exponent: 0 } });
  });
  it.each(["0", "-1", "abc", "", "1.2.3"])("refuses %j", (raw) => {
    const r = parseUsdPrice(raw);
    expect(r.ok).toBe(false);
  });
  it("refuses NaN and Infinity", () => {
    expect(parseUsdPrice(Number.NaN).ok).toBe(false);
    expect(parseUsdPrice(Number.POSITIVE_INFINITY).ok).toBe(false);
  });
});

describe("valueMicroUsd", () => {
  it("values 1.5 tokens of 6 decimals at $2 as $3", () => {
    const price = parseUsdPrice("2");
    if (!price.ok) throw new Error("setup");
    expect(valueMicroUsd(1_500_000n, 6, price.value)).toBe(3_000_000n);
  });
  it("rounds down, never up", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 10n ** 18n }), fc.integer({ min: 0, max: 12 }), fc.bigInt({ min: 1n, max: 10n ** 12n }), fc.integer({ min: 0, max: 12 }), (amount, decimals, mantissa, exponent) => {
        const v = valueMicroUsd(amount, decimals, { mantissa, exponent });
        // v / 1e6 <= amount/10^dec × mantissa/10^exp  ⇔  v × 10^dec × 10^exp <= amount × mantissa × 1e6
        expect(v * 10n ** BigInt(decimals) * 10n ** BigInt(exponent) <= amount * mantissa * 1_000_000n).toBe(true);
      }),
    );
  });
});

describe("ceilDiv", () => {
  it("is the smallest integer not below a/b", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: 10n ** 30n }), fc.bigInt({ min: 1n, max: 10n ** 15n }), (a, b) => {
        const c = ceilDiv(a, b);
        expect(c * b >= a).toBe(true);
        expect((c - 1n) * b < a || a === 0n).toBe(true);
      }),
    );
  });
});

describe("dollar input and display", () => {
  it("parses typed dollars to micro-USD", () => {
    expect(parseUsdInput("25.5")).toEqual({ ok: true, value: 25_500_000n });
  });
  it("refuses zero, negatives and over-precise amounts", () => {
    for (const t of ["0", "-3", "1.1234567", "1e3"]) expect(parseUsdInput(t).ok).toBe(false);
  });
  it("formats with grouping and cents, rounding down", () => {
    expect(formatUsd(1_234_567_899n)).toBe("$1,234.56");
  });
});

describe("usdPriceText", () => {
  it("prints a price exactly as parsed", () => {
    for (const text of ["150.12", "0.0000012", "512", "1.5"]) {
      const p = parseUsdPrice(text);
      if (!p.ok) throw new Error(p.detail);
      expect(usdPriceText(p.value)).toBe(text);
    }
  });
});

describe("parseTokenInput", () => {
  it("reads a typed SOL amount into lamports exactly", () => {
    expect(parseTokenInput("0.25", 9)).toEqual({ ok: true, value: 250_000_000n });
    expect(parseTokenInput("1", 9)).toEqual({ ok: true, value: 1_000_000_000n });
    expect(parseTokenInput("0.000000001", 9)).toEqual({ ok: true, value: 1n });
  });
  it("refuses zero, junk and more decimals than the token has", () => {
    expect(parseTokenInput("0", 9)).toMatchObject({ ok: false, code: "AMOUNT_NOT_POSITIVE" });
    expect(parseTokenInput("1e3", 9)).toMatchObject({ ok: false });
    expect(parseTokenInput("0.0000000001", 9)).toMatchObject({ ok: false, code: "AMOUNT_TOO_SMALL" });
  });
});
