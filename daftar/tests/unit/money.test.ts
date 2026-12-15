import { describe, expect, it } from "vitest";
import { applyBasisPoints, divRound, formatMoney, parseMoney, sumMinor, toDecimalString } from "@/lib/money";

describe("parseMoney", () => {
  it("parses KWD with three decimals", () => {
    expect(parseMoney("0.250")).toBe(250);
    expect(parseMoney("1.500")).toBe(1500);
    expect(parseMoney("12.750")).toBe(12750);
    expect(parseMoney("12.75")).toBe(12750);
    expect(parseMoney("12")).toBe(12000);
    expect(parseMoney(".5")).toBe(500);
  });
  it("accepts Arabic-Indic digits and separators", () => {
    expect(parseMoney("١٢٫٧٥٠")).toBe(12750);
    expect(parseMoney("۱۲۳")).toBe(123000);
    expect(parseMoney("1,250.500")).toBe(1250500);
  });
  it("rejects invalid input and extra precision", () => {
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("1.2345")).toBeNull();
    expect(parseMoney("1,25")).toBeNull();
    expect(parseMoney("1.2.3")).toBeNull();
    expect(parseMoney("12.7500")).toBe(12750);
  });
  it("respects two-decimal currencies", () => {
    expect(parseMoney("10.5", "SAR")).toBe(1050);
    expect(parseMoney("10.505", "SAR")).toBeNull();
  });
  it("never suffers floating-point drift", () => {
    expect(parseMoney("0.1")! + parseMoney("0.2")!).toBe(parseMoney("0.3"));
    expect(parseMoney(1.005)).toBe(1005);
  });
});

describe("formatting", () => {
  it("formats exact decimals", () => {
    expect(toDecimalString(12750)).toBe("12.750");
    expect(toDecimalString(5)).toBe("0.005");
    expect(toDecimalString(-1500)).toBe("-1.500");
    expect(formatMoney(1250500, "KWD", { locale: "ar" })).toBe("1,250.500 د.ك");
    expect(formatMoney(1250500, "KWD", { locale: "en" })).toBe("KD 1,250.500");
    expect(formatMoney(1050, "SAR", { locale: "en" })).toBe("SAR 10.50");
    expect(formatMoney(500, "KWD", { symbol: false, signed: true })).toBe("+0.500");
  });
  it("refuses fractional minor units", () => {
    expect(() => toDecimalString(1.5)).toThrow();
    expect(() => sumMinor([1, 0.5])).toThrow();
  });
});

describe("rounding", () => {
  it("rounds half away from zero with integer maths", () => {
    expect(divRound(5, 2)).toBe(3);
    expect(divRound(-5, 2)).toBe(-3);
    expect(divRound(4, 3)).toBe(1);
    expect(applyBasisPoints(10000, 250)).toBe(250);
    expect(applyBasisPoints(333, 5000)).toBe(167);
    expect(() => divRound(1, 0)).toThrow();
  });
});
