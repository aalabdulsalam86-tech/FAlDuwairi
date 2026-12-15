import { describe, expect, it } from "vitest";
import { eachDate, resolvePeriod, todayInZone } from "@/lib/finance/period";

// 2026-03-15 22:30 UTC is already 2026-03-16 01:30 in Kuwait.
const now = new Date(Date.UTC(2026, 2, 15, 22, 30));

describe("periods in the business time zone", () => {
  it("uses Kuwait's date, not UTC's", () => {
    expect(todayInZone("Asia/Kuwait", now)).toBe("2026-03-16");
    expect(todayInZone("UTC", now)).toBe("2026-03-15");
  });
  it("today and yesterday", () => {
    expect(resolvePeriod("today", "Asia/Kuwait", undefined, now)).toMatchObject({
      from: "2026-03-16",
      to: "2026-03-16",
      previous: { from: "2026-03-15", to: "2026-03-15" },
    });
    expect(resolvePeriod("yesterday", "Asia/Kuwait", undefined, now)).toMatchObject({ from: "2026-03-15" });
  });
  it("last 7 days compares with the 7 before", () => {
    expect(resolvePeriod("last7", "Asia/Kuwait", undefined, now)).toMatchObject({
      from: "2026-03-10",
      to: "2026-03-16",
      previous: { from: "2026-03-03", to: "2026-03-09" },
    });
  });
  it("this month compares with the same days last month", () => {
    expect(resolvePeriod("this_month", "Asia/Kuwait", undefined, now)).toMatchObject({
      from: "2026-03-01",
      to: "2026-03-16",
      previous: { from: "2026-02-01", to: "2026-02-16" },
    });
    const endOfMarch = new Date(Date.UTC(2026, 2, 31, 10));
    expect(resolvePeriod("this_month", "Asia/Kuwait", undefined, endOfMarch).previous).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });
  it("last month and custom ranges", () => {
    expect(resolvePeriod("last_month", "Asia/Kuwait", undefined, now)).toMatchObject({
      from: "2026-02-01",
      to: "2026-02-28",
      previous: { from: "2026-01-01", to: "2026-01-31" },
    });
    expect(resolvePeriod("custom", "Asia/Kuwait", { from: "2026-03-10", to: "2026-03-01" }, now)).toMatchObject({
      from: "2026-03-01",
      to: "2026-03-10",
      previous: { from: "2026-02-19", to: "2026-02-28" },
    });
    expect(resolvePeriod("custom", "Asia/Kuwait", { from: "2026-02-31" }, now).from).toBe("2026-02-15");
  });
  it("lists dates", () => {
    expect(eachDate({ from: "2026-02-27", to: "2026-03-02" })).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  });
});
