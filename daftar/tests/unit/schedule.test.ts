import { describe, expect, it } from "vitest";
import { anchorDate, isSameMonth, monthGrid, shiftAnchor, weekDays, weekdayOf } from "@/app/app/calendar/_lib/grid";

describe("calendar grid (week starts on Sunday)", () => {
  it("numbers weekdays 0 = Sunday … 6 = Saturday, like closed_weekdays", () => {
    expect(weekdayOf("2026-12-13")).toBe(0); // Sunday
    expect(weekdayOf("2026-12-18")).toBe(5); // Friday
    expect(weekdayOf("2026-12-19")).toBe(6); // Saturday
  });

  it("a month view covers whole Sunday-to-Saturday weeks", () => {
    const g = monthGrid("2026-12-15");
    expect(g.monthStart).toBe("2026-12-01");
    expect(g.monthEnd).toBe("2026-12-31");
    expect(g.from).toBe("2026-11-29");
    expect(g.to).toBe("2027-01-02");
    expect(g.weeks).toHaveLength(5);
    for (const week of g.weeks) {
      expect(week).toHaveLength(7);
      expect(weekdayOf(week[0]!)).toBe(0);
    }
  });

  it("handles a month starting on Sunday and February", () => {
    const feb = monthGrid("2026-02-10");
    expect(feb.from).toBe("2026-02-01");
    expect(feb.to).toBe("2026-02-28");
    expect(feb.weeks).toHaveLength(4);
    const leap = monthGrid("2028-02-29");
    expect(leap.monthEnd).toBe("2028-02-29");
  });

  it("week view starts on the Sunday before", () => {
    expect(weekDays("2026-12-17")).toEqual([
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
    ]);
    expect(weekDays("2026-12-13")[0]).toBe("2026-12-13");
    expect(weekDays("2027-01-02")[0]).toBe("2026-12-27");
  });

  it("moves by a month (clamping the day) or a week", () => {
    expect(shiftAnchor("2026-01-31", "month", 1)).toBe("2026-02-28");
    expect(shiftAnchor("2026-03-31", "month", -1)).toBe("2026-02-28");
    expect(shiftAnchor("2026-12-15", "month", 1)).toBe("2027-01-15");
    expect(shiftAnchor("2026-12-29", "week", 1)).toBe("2027-01-05");
    expect(shiftAnchor("2026-12-03", "week", -1)).toBe("2026-11-26");
  });

  it("falls back to today for missing or invalid URL dates", () => {
    expect(anchorDate("2026-02-30", "2026-12-15")).toBe("2026-12-15");
    expect(anchorDate(undefined, "2026-12-15")).toBe("2026-12-15");
    expect(anchorDate("2027-01-09", "2026-12-15")).toBe("2027-01-09");
    expect(isSameMonth("2026-12-01", "2026-12-31")).toBe(true);
    expect(isSameMonth("2026-11-30", "2026-12-01")).toBe(false);
  });
});
