import { describe, expect, it } from "vitest";
import {
  businessProfileSchema,
  csvCell,
  deliverySettingsSchema,
  detectImageType,
  invoiceSettingsSchema,
  profileSchema,
  templateSchema,
  toCsv,
} from "@/lib/validation/settings";

const issues = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries((r.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));

const delivery = (patch: Record<string, unknown> = {}) => ({
  slots: [],
  maxOrdersPerDay: "",
  closedWeekdays: [],
  stockDeductOn: "confirmed",
  zones: [],
  ...patch,
});

describe("businessProfileSchema", () => {
  const base = { name: "Rose", slug: "rose-kw", category: "desserts", channels: ["instagram", "instagram"], phone: "", instagram: "", address: " ", orderPrefix: "rd" };

  it("normalises the profile", () => {
    const r = businessProfileSchema("KW").safeParse({ ...base, phone: "+965 5000 1234" });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ channels: ["instagram"], phone: "+96550001234", instagram: null, address: null, orderPrefix: "RD" });
  });

  it("checks the phone against the business country", () => {
    expect(issues(businessProfileSchema("KW").safeParse({ ...base, phone: "123" }))).toMatchObject({ phone: "invalidPhone" });
  });
});

describe("deliverySettingsSchema", () => {
  it("parses capacity, closed days and fees in minor units", () => {
    const r = deliverySettingsSchema("KWD").safeParse(
      delivery({
        maxOrdersPerDay: "25",
        closedWeekdays: [5, "5", 0],
        zones: [
          { governorate: "capital", area: null, fee: "1.250", isActive: true },
          { governorate: "capital", area: "sharq", fee: "2", isActive: false },
        ],
      }),
    );
    expect(r.success).toBe(true);
    expect(r.data?.maxOrdersPerDay).toBe(25);
    expect(r.data?.closedWeekdays).toEqual([0, 5]);
    expect(r.data?.zones).toEqual([
      { governorate: "capital", area: null, feeMinor: 1250, isActive: true },
      { governorate: "capital", area: "sharq", feeMinor: 2000, isActive: false },
    ]);
  });

  it("treats an empty capacity as no limit", () => {
    expect(deliverySettingsSchema("KWD").safeParse(delivery()).data?.maxOrdersPerDay).toBeNull();
  });

  it("reports missing fees, bad amounts and duplicate zones by row", () => {
    const r = deliverySettingsSchema("KWD").safeParse(
      delivery({
        maxOrdersPerDay: "0",
        zones: [
          { governorate: "hawalli", area: "", fee: "", isActive: true },
          { governorate: "hawalli", area: null, fee: "abc", isActive: true },
          { governorate: "ahmadi", area: "Fintas", fee: "1", isActive: true },
          { governorate: "ahmadi", area: "fintas", fee: "1", isActive: true },
        ],
      }),
    );
    expect(issues(r)).toMatchObject({
      maxOrdersPerDay: "positiveNumber",
    });
    const r2 = deliverySettingsSchema("KWD").safeParse(
      delivery({
        zones: [
          { governorate: "hawalli", area: "", fee: "", isActive: true },
          { governorate: "hawalli", area: null, fee: "abc", isActive: true },
          { governorate: "ahmadi", area: "Fintas", fee: "1", isActive: true },
          { governorate: "ahmadi", area: "fintas", fee: "1", isActive: true },
        ],
      }),
    );
    expect(issues(r2)).toMatchObject({
      "zones.0.fee": "requiredField",
      "zones.1.fee": "invalidAmount",
      "zones.1.area": "duplicateZone",
      "zones.3.area": "duplicateZone",
    });
  });
});

describe("invoice, template and profile schemas", () => {
  const invoice = {
    invoicePrefix: "inv",
    invoiceLanguage: "bilingual",
    invoiceTheme: "classic",
    invoiceTerms: "",
    invoiceFooter: "  Thanks!  ",
    paymentInstructions: null,
    invoiceDueDays: "7",
    showInvoiceQr: true,
  };

  it("parses invoice settings", () => {
    const r = invoiceSettingsSchema.safeParse(invoice);
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ invoicePrefix: "INV", invoiceTerms: null, invoiceFooter: "Thanks!", invoiceDueDays: 7 });
    expect(issues(invoiceSettingsSchema.safeParse({ ...invoice, invoiceDueDays: "400" }))).toMatchObject({ invoiceDueDays: "dueDaysRange" });
    expect(invoiceSettingsSchema.safeParse({ ...invoice, invoiceTheme: "neon" }).success).toBe(false);
  });

  it("checks templates and profile values", () => {
    expect(templateSchema.safeParse({ key: "order_ready", language: "ar", body: " هلا " }).data?.body).toBe("هلا");
    expect(issues(templateSchema.safeParse({ key: "order_ready", language: "en", body: "  " }))).toMatchObject({ body: "requiredField" });
    expect(templateSchema.safeParse({ key: "unknown", language: "en", body: "x" }).success).toBe(false);
    expect(profileSchema.safeParse({ fullName: "Sara", locale: "en", theme: "system" }).success).toBe(true);
    expect(profileSchema.safeParse({ fullName: "Sara", locale: "fr", theme: "system" }).success).toBe(false);
  });
});

describe("detectImageType", () => {
  it("recognises JPEG, PNG and WebP by their bytes only", () => {
    expect(detectImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.mime).toBe("image/jpeg");
    expect(detectImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.ext).toBe("png");
    expect(detectImageType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))?.ext).toBe("webp");
    expect(detectImageType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(detectImageType(new TextEncoder().encode("GIF89a"))).toBeNull();
    expect(detectImageType(new Uint8Array([]))).toBeNull();
  });
});

describe("CSV export", () => {
  it("quotes, neutralises formulas and keeps numbers", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-1.500")).toBe("-1.500");
    expect(csvCell("+96550001234")).toBe("+96550001234");
    expect(csvCell(-3)).toBe("-3");
    expect(csvCell(new Date("2026-12-15T10:00:00Z"))).toBe("2026-12-15T10:00:00.000Z");
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"');
  });

  it("writes a BOM, a header and CRLF rows", () => {
    const csv = toCsv(["name", "total"], [{ name: "سارة", total: "12.500" }, { name: "Line\nbreak", total: null }]);
    expect(csv.startsWith("﻿name,total\r\n")).toBe(true);
    expect(csv).toContain("سارة,12.500\r\n");
    expect(csv).toContain('"Line\nbreak",\r\n');
  });
});
