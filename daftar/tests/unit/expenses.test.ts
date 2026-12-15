import { describe, expect, it } from "vitest";
import {
  dueRuns,
  expenseCategoryInputSchema,
  expenseInputSchema,
  nextRunDate,
  recurringExpenseInputSchema,
  sniffReceiptType,
} from "@/lib/validation/expense";
import { csvCell, toCsv } from "@/app/app/payments/_lib/csv";

describe("recurring expense dates", () => {
  it("weekly adds seven days, across months and years", () => {
    expect(nextRunDate("2026-12-29", "weekly")).toBe("2027-01-05");
    expect(nextRunDate("2028-02-26", "weekly")).toBe("2028-03-04");
  });

  it("monthly follows the anchor's day through short months", () => {
    const anchor = "2027-01-31";
    const feb = nextRunDate("2027-01-31", "monthly", anchor);
    expect(feb).toBe("2027-02-28");
    const mar = nextRunDate(feb, "monthly", anchor);
    expect(mar).toBe("2027-03-31");
    expect(nextRunDate(mar, "monthly", anchor)).toBe("2027-04-30");
    expect(nextRunDate("2027-04-30", "monthly", anchor)).toBe("2027-05-31");
  });

  it("monthly uses Feb 29 in leap years", () => {
    expect(nextRunDate("2028-01-31", "monthly", "2028-01-31")).toBe("2028-02-29");
    expect(nextRunDate("2028-02-29", "monthly", "2028-01-31")).toBe("2028-03-31");
    expect(nextRunDate("2028-01-30", "monthly", "2028-01-30")).toBe("2028-02-29");
  });

  it("monthly without an anchor follows the current day", () => {
    expect(nextRunDate("2026-12-15", "monthly")).toBe("2027-01-15");
    expect(nextRunDate("2026-12-31", "monthly")).toBe("2027-01-31");
  });

  it("yearly keeps the anchor's month and day when the year has it", () => {
    expect(nextRunDate("2028-02-29", "yearly", "2028-02-29")).toBe("2029-02-28");
    expect(nextRunDate("2029-02-28", "yearly", "2028-02-29")).toBe("2030-02-28");
    expect(nextRunDate("2031-02-28", "yearly", "2028-02-29")).toBe("2032-02-29");
    expect(nextRunDate("2026-06-10", "yearly")).toBe("2027-06-10");
  });

  it("rejects invalid dates", () => {
    expect(() => nextRunDate("2026-02-30", "monthly")).toThrow(RangeError);
  });
});

describe("due runs for the cron job", () => {
  it("returns nothing before the next run date", () => {
    expect(dueRuns("2026-12-20", "monthly", "2026-12-20", "2026-12-15")).toEqual({ runs: [], skipped: 0, nextRunOn: "2026-12-20" });
  });

  it("creates the run due today and moves to the next one", () => {
    expect(dueRuns("2026-12-15", "monthly", "2026-12-15", "2026-12-15")).toEqual({
      runs: ["2026-12-15"],
      skipped: 0,
      nextRunOn: "2027-01-15",
    });
  });

  it("catches up missed runs, following the anchor day", () => {
    expect(dueRuns("2027-01-31", "monthly", "2027-01-31", "2027-04-01")).toEqual({
      runs: ["2027-01-31", "2027-02-28", "2027-03-31"],
      skipped: 0,
      nextRunOn: "2027-04-30",
    });
  });

  it("keeps only the 12 most recent missed runs", () => {
    const plan = dueRuns("2026-01-04", "weekly", null, "2026-12-15");
    expect(plan.runs).toHaveLength(12);
    expect(plan.skipped).toBe(50 - 12);
    expect(plan.runs.at(-1)).toBe("2026-12-13");
    expect(plan.runs[0]).toBe("2026-09-27");
    expect(plan.nextRunOn).toBe("2026-12-20");
  });

  it("honours a smaller cap", () => {
    expect(dueRuns("2026-01-01", "monthly", "2026-01-01", "2026-12-15", 2).runs).toEqual(["2026-11-01", "2026-12-01"]);
  });
});

describe("expense validation", () => {
  const schema = expenseInputSchema("KWD");
  const base = { amount: "12.750", spentOn: "2026-12-15", categoryId: "0c315e2d-ebad-4114-bf2c-de049b7f6c18" };

  it("parses money to integer fils and empty strings to null", () => {
    const r = schema.parse({ ...base, paymentMethod: "", orderId: "", description: "  ", receiptPath: "" });
    expect(r.amount).toBe(12750);
    expect(r.paymentMethod).toBeNull();
    expect(r.orderId).toBeNull();
    expect(r.description).toBeNull();
    expect(r.receiptPath).toBeNull();
  });

  it("requires amount, date and category", () => {
    const r = schema.safeParse({ amount: "", spentOn: "", categoryId: "" });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => `${i.path.join(".")}:${i.message}`);
    expect(paths).toEqual(expect.arrayContaining(["amount:requiredField", "spentOn:requiredField", "categoryId:requiredField"]));
  });

  it("rejects zero, negative and over-precise amounts", () => {
    expect(schema.safeParse({ ...base, amount: "0" }).success).toBe(false);
    expect(schema.safeParse({ ...base, amount: "-1" }).success).toBe(false);
    expect(schema.safeParse({ ...base, amount: "1.2345" }).success).toBe(false);
  });

  it("rejects unknown payment methods and impossible dates", () => {
    expect(schema.safeParse({ ...base, paymentMethod: "bitcoin" }).success).toBe(false);
    expect(schema.safeParse({ ...base, spentOn: "2026-02-30" }).success).toBe(false);
  });

  it("custom categories default the English name to the Arabic one", () => {
    expect(expenseCategoryInputSchema.parse({ nameAr: "ضيافة", nameEn: "" })).toEqual({ nameAr: "ضيافة", nameEn: "ضيافة", kind: "operating" });
    expect(expenseCategoryInputSchema.safeParse({ nameAr: " ", kind: "stock" }).success).toBe(false);
  });

  it("recurring expenses need a frequency and a first date", () => {
    const s = recurringExpenseInputSchema("KWD");
    expect(s.safeParse({ ...base, description: "إيجار", frequency: "daily", nextRunOn: "2026-12-31" }).success).toBe(false);
    expect(s.parse({ ...base, description: "إيجار", frequency: "monthly", nextRunOn: "2026-12-31" })).toMatchObject({
      amount: 12750,
      frequency: "monthly",
      nextRunOn: "2026-12-31",
      isActive: true,
    });
  });
});

describe("receipt type sniffing", () => {
  const bytes = (...b: number[]) => new Uint8Array(b);
  const text = (s: string) => new TextEncoder().encode(s);
  it("recognises images and PDF by their first bytes", () => {
    expect(sniffReceiptType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(sniffReceiptType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
    expect(sniffReceiptType(text("RIFF\u0000\u0000\u0000\u0000WEBPVP8 "))).toBe("image/webp");
    expect(sniffReceiptType(text("%PDF-1.7\n"))).toBe("application/pdf");
    expect(sniffReceiptType(text("\u0000\u0000\u0000\u0018ftypheic"))).toBe("image/heic");
  });
  it("rejects anything else", () => {
    expect(sniffReceiptType(text("<html><script>"))).toBeNull();
    expect(sniffReceiptType(text("MZ\u0090\u0000"))).toBeNull();
    expect(sniffReceiptType(bytes())).toBeNull();
  });
});

describe("CSV export", () => {
  it("neutralises formulas in text cells but keeps numbers", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+965")).toBe(`"'+965"`);
    expect(csvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(csvCell("-12.500")).toBe("-12.500");
    expect(csvCell(-12500)).toBe("-12500");
    expect(csvCell("12.500")).toBe("12.500");
  });
  it("quotes commas, quotes and new lines", () => {
    expect(csvCell("a,b")).toBe(`"a,b"`);
    expect(csvCell('say "hi"')).toBe(`"say ""hi"""`);
    expect(csvCell("line1\nline2")).toBe(`"line1\nline2"`);
    expect(csvCell(null)).toBe("");
  });
  it("starts with a BOM for Arabic in Excel", () => {
    expect(toCsv(["التاريخ", "المبلغ"], [["2026-12-15", "1.000"]])).toBe("﻿التاريخ,المبلغ\r\n2026-12-15,1.000\r\n");
  });
});
