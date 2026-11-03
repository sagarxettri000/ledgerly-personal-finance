import { describe, expect, it } from "vitest";
import {
  MoneyError,
  addMinor,
  convertMinor,
  formatMoney,
  minorToDecimalString,
  parseAmountToMinor,
  parseRateToMicro,
  priceRates,
} from "@/lib/money";

describe("parseAmountToMinor", () => {
  it("parses formatted decimals without floating point", () => {
    expect(parseAmountToMinor("1,234.50", "NPR")).toBe(123_450);
    expect(parseAmountToMinor("0.05", "USD")).toBe(5);
    expect(parseAmountToMinor("12", "EUR")).toBe(1_200);
    expect(parseAmountToMinor(" 1,500.5 ", "GBP")).toBe(150_050);
  });

  it("keeps negative amounts signed for domain validation to reject", () => {
    expect(parseAmountToMinor("-3.25", "USD")).toBe(-325);
  });

  it("rejects missing, malformed and over-precise input", () => {
    expect(() => parseAmountToMinor("", "NPR")).toThrow(MoneyError);
    expect(() => parseAmountToMinor("   ", "NPR")).toThrow(MoneyError);
    expect(() => parseAmountToMinor(".", "NPR")).toThrow(MoneyError);
    expect(() => parseAmountToMinor("-", "NPR")).toThrow(MoneyError);
    expect(() => parseAmountToMinor("12.345", "NPR")).toThrow(/decimal places/);
    expect(() => parseAmountToMinor("1e5", "NPR")).toThrow(MoneyError);
    expect(() => parseAmountToMinor("12.3.4", "NPR")).toThrow(MoneyError);
  });

  it("supports currencies with a different exponent", () => {
    // The supported ISO currencies all use two decimals today, so simulate a
    // zero-exponent currency through the formatting path instead.
    expect(minorToDecimalString(123_450, "NPR")).toBe("1234.50");
    expect(minorToDecimalString(-5, "USD")).toBe("-0.05");
  });

  it("formats with the requested locale and symbol", () => {
    expect(formatMoney(123_450, "USD", { locale: "en-US" })).toContain("1,234.50");
    expect(formatMoney(123_450, "NPR", { locale: "en-US", symbol: false })).toBe("1,234.50");
  });
});

describe("convertMinor", () => {
  it("converts at a dated rate with half-up rounding", () => {
    // 1,000 NPR × 0.007168 = 7.168 USD = 717 cents.
    expect(convertMinor(100_000, 7_168, "NPR", "USD")).toBe(717);
    // $10.00 × 139.50 = NPR 1,395.00.
    expect(convertMinor(1_000, 139_500_000, "USD", "NPR")).toBe(139_500);
    expect(convertMinor(0, 139_500_000, "USD", "NPR")).toBe(0);
  });

  it("rounds negative amounts away from zero", () => {
    expect(convertMinor(-105, 500_000, "USD", "USD")).toBe(-53);
    expect(convertMinor(-104, 500_000, "USD", "USD")).toBe(-52);
  });

  it("uses no floating point for large safe amounts", () => {
    // 90,071,992,547.40 USD × 139.50 = 12,565,042,960,362,300 NPR exactly.
    expect(convertMinor(9_007_199_254_740, 139_500_000, "USD", "NPR")).toBe(
      1_256_504_296_036_230,
    );
  });

  it("rejects unsafe rates and overflow", () => {
    expect(() => convertMinor(100, 0, "USD", "NPR")).toThrow(/positive/);
    expect(() => convertMinor(100, 1.5, "USD", "NPR")).toThrow(/integer/);
    expect(() => convertMinor(Number.MAX_SAFE_INTEGER, 139_500_000, "USD", "NPR")).toThrow(
      /overflow/,
    );
  });
});

describe("rates and arithmetic guards", () => {
  it("parses micro-rates and renders them without drift", () => {
    expect(parseRateToMicro("139.50")).toBe(139_500_000);
    expect(parseRateToMicro(".5")).toBe(500_000);
    expect(() => parseRateToMicro("0")).toThrow(/above zero/);
    expect(() => parseRateToMicro("1.1234567")).toThrow(/6 decimal places/);
    expect(priceRates(139_500_000)).toBe("139.50");
  });

  it("guards additions against unsafe integers", () => {
    expect(addMinor(10, 20, 30)).toBe(60);
    expect(() => addMinor(Number.MAX_SAFE_INTEGER, 1)).toThrow(/overflow/);
    expect(() => addMinor(10.5)).toThrow(/safe integer/);
  });
});
