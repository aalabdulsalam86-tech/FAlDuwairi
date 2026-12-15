import { describe, expect, it } from "vitest";
import { formatPhone, isDemoPhone, normalizePhone } from "@/lib/phone";
import { DEFAULT_TEMPLATES, renderTemplate, unknownPlaceholders, whatsappLink } from "@/lib/whatsapp";
import { AREAS, findArea, formatAddress, GOVERNORATES, mapsLink } from "@/lib/kuwait/areas";

describe("demo phone numbers", () => {
  it("uses an unallocated Kuwaiti range and never links WhatsApp to it", () => {
    expect(isDemoPhone("+96530000001")).toBe(true);
    expect(isDemoPhone("+96550000001")).toBe(false); // a real STC mobile range
    expect(normalizePhone("30000001")).toBe("+96530000001");
    expect(normalizePhone("+96530000042")).toBe("+96530000042");
    expect(normalizePhone("30010001")).toBeNull();
    expect(formatPhone("+96530000001")).toBe("+965 3000 0001");
    expect(whatsappLink("+96530000001", "hi")).toBe("https://wa.me/?text=hi");
    expect(whatsappLink("+96599887766", "hi")).toBe("https://wa.me/96599887766?text=hi");
  });
});

describe("phone normalisation", () => {
  it("normalises Kuwaiti numbers to E.164", () => {
    expect(normalizePhone("99887766")).toBe("+96599887766");
    expect(normalizePhone("9988 7766")).toBe("+96599887766");
    expect(normalizePhone("+965 9988-7766")).toBe("+96599887766");
    expect(normalizePhone("0096599887766")).toBe("+96599887766");
    expect(normalizePhone("٩٩٨٨٧٧٦٦")).toBe("+96599887766");
    expect(normalizePhone("+966501234567")).toBe("+966501234567");
  });
  it("rejects invalid numbers", () => {
    expect(normalizePhone("123")).toBeNull();
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("abc")).toBeNull();
  });
  it("formats for display", () => {
    expect(formatPhone("+96599887766")).toBe("+965 9988 7766");
  });
});

describe("WhatsApp templates", () => {
  it("fills the order confirmation", () => {
    const msg = renderTemplate(DEFAULT_TEMPLATES.order_confirmation.ar, {
      customer_name: "نورة",
      order_number: "DF-2026-0001",
      order_total: "30.000",
      paid_amount: "10.000",
      remaining_amount: "20.000",
      delivery_date: "2026-03-20",
      business_name: "روز للحلويات",
    });
    expect(msg).toContain("هلا نورة 🌷");
    expect(msg).toContain("تم تأكيد طلبك رقم DF-2026-0001");
    expect(msg).toContain("المتبقي: 20.000 د.ك");
    expect(msg).toContain("شكراً لثقتك في روز للحلويات");
  });
  it("drops lines whose values are missing", () => {
    const msg = renderTemplate(DEFAULT_TEMPLATES.payment_reminder.ar, {
      customer_name: "نورة",
      order_number: "DF-2026-0002",
      remaining_amount: "5.000",
    });
    expect(msg).not.toContain("{{payment_link}}");
    expect(msg).not.toMatch(/\n{3,}/);
    expect(msg).toContain("المبلغ المتبقي: 5.000 د.ك");
  });
  it("keeps unknown placeholders visible and reports them", () => {
    expect(renderTemplate("Hi {{nickname}}", {})).toBe("Hi {{nickname}}");
    expect(unknownPlaceholders("{{customer_name}} {{nickname}}")).toEqual(["nickname"]);
  });
  it("builds click-to-chat links", () => {
    expect(whatsappLink("+96599887766", "هلا")).toBe("https://wa.me/96599887766?text=%D9%87%D9%84%D8%A7");
    expect(whatsappLink(null, "hi")).toBe("https://wa.me/?text=hi");
  });
});

describe("Kuwait addresses", () => {
  it("covers all six governorates with unique area slugs", () => {
    expect(GOVERNORATES).toHaveLength(6);
    const slugs = GOVERNORATES.flatMap((g) => AREAS[g].map((a) => a.slug));
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const g of GOVERNORATES) expect(AREAS[g].length).toBeGreaterThan(5);
  });
  it("formats an address and a maps link", () => {
    const a = { area: "salmiya", block: "10", street: "5", building: "12", paciNumber: "12345678" };
    expect(findArea("السالمية")?.governorate).toBe("hawalli");
    expect(formatAddress(a, "ar")).toBe("السالمية، قطعة 10، شارع 5، منزل/بناية 12، الرقم الآلي 12345678");
    expect(formatAddress(a, "en")).toBe("Salmiya, Block 10, Street 5, House/Bldg 12, PACI 12345678");
    expect(mapsLink(a, "ar")).toContain("google.com/maps/search");
    expect(mapsLink({ mapsUrl: "https://maps.app.goo.gl/x" }, "ar")).toBe("https://maps.app.goo.gl/x");
    expect(mapsLink({ mapsUrl: "javascript:alert(1)" }, "ar")).toBeNull();
  });
});
