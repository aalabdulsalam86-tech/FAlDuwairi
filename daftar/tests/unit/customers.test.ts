import { describe, expect, it } from "vitest";
import {
  csvCell,
  customerInputSchema,
  customerSegments,
  DEFAULT_SEGMENT_RULES,
  detectDelimiter,
  IMPORT_MAX_ROWS,
  isEmptyAddress,
  mapHeaders,
  normalizeInstagram,
  parseCsv,
  parseCustomerCsv,
  parseSegmentRules,
  segmentCutoffs,
  stripBom,
  toCsv,
  type SegmentStats,
} from "@/lib/validation/customer";
import { inviteSchema, isInvitableRole, isInviteToken, maskEmail, sameEmail } from "@/lib/validation/team";

const BOM = "﻿";

describe("CSV parsing", () => {
  it("parses quotes, escaped quotes, embedded separators and CRLF", () => {
    expect(parseCsv('a,b,c\r\n"x, y","say ""hi""","line1\nline2"\r\n')).toEqual([
      ["a", "b", "c"],
      ["x, y", 'say "hi"', "line1\nline2"],
    ]);
  });

  it("skips blank rows and keeps empty cells", () => {
    expect(parseCsv("a,b\n\n1,\n,2\n")).toEqual([
      ["a", "b"],
      ["1", ""],
      ["", "2"],
    ]);
  });

  it("detects semicolon and tab delimiters (Excel in Arabic/European locales)", () => {
    expect(detectDelimiter("name;phone\nA;1")).toBe(";");
    expect(detectDelimiter("name\tphone\nA\t1")).toBe("\t");
    expect(detectDelimiter("name,phone\nA,1")).toBe(",");
    expect(parseCsv("a;b\n1;2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("strips the UTF-8 byte order mark", () => {
    expect(stripBom(`${BOM}name`)).toBe("name");
    expect(parseCsv(`${BOM}name,phone\nA,1`)[0]).toEqual(["name", "phone"]);
  });
});

describe("CSV export escaping", () => {
  it("guards formula injection with a leading apostrophe", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+96512345678")).toBe("'+96512345678");
    expect(csvCell("-2")).toBe("'-2");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("\tx")).toBe("'\tx");
  });

  it("leaves numbers and plain text alone, quotes separators", () => {
    expect(csvCell(-1500)).toBe("-1500");
    expect(csvCell("سارة")).toBe("سارة");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell(null)).toBe("");
  });

  it("writes a BOM and CRLF line ends so Excel reads Arabic", () => {
    const csv = toCsv([
      ["الاسم", "الهاتف"],
      ["سارة", "+96530001234"],
    ]);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv).toBe(`${BOM}الاسم,الهاتف\r\nسارة,'+96530001234\r\n`);
  });

  it("round-trips an exported file through the importer", () => {
    const csv = toCsv([
      ["Name", "Phone", "Notes"],
      ["Sara", "+96530001234", "=1+1"],
    ]);
    const parsed = parseCustomerCsv(csv);
    expect(parsed.headerError).toBeNull();
    expect(parsed.rows[0]).toMatchObject({ name: "Sara", phone: "+96530001234", notes: "=1+1", errors: {} });
  });
});

describe("customer CSV import", () => {
  it("maps Arabic and English headers, including spelling variants", () => {
    expect(mapHeaders(["الاسم", "رقم الهاتف", "انستقرام", "البريد الإلكتروني", "المنطقة", "ملاحظات"])).toEqual({
      name: 0,
      phone: 1,
      instagram: 2,
      email: 3,
      area: 4,
      notes: 5,
    });
    expect(mapHeaders(["Customer Name", "Mobile", "E-mail"])).toEqual({ name: 0, phone: 1, email: 2 });
  });

  it("validates rows and flags in-file duplicate phones", () => {
    const text = [
      "الاسم;الهاتف;انستغرام;الايميل;المنطقة",
      "سارة;3000 1234;@sara.kw;SARA@example.com;السالمية",
      ";3000 9999;;;",
      "نورة;123;not a handle!;bad-email;منطقة مجهولة",
      "مريم;+965 3000 1234;;;",
    ].join("\r\n");
    const { rows, headerError } = parseCustomerCsv(BOM + text);
    expect(headerError).toBeNull();
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      line: 2,
      name: "سارة",
      phone: "+96530001234",
      instagram: "sara.kw",
      email: "sara@example.com",
      area: "salmiya",
      governorate: "hawalli",
      errors: {},
      duplicateOf: null,
    });
    expect(rows[1]!.errors).toEqual({ name: "requiredField" });
    expect(rows[2]!.errors).toEqual({ phone: "invalidPhone", instagram: "invalidInstagram", email: "invalidEmail" });
    expect(rows[2]).toMatchObject({ area: "منطقة مجهولة", governorate: null });
    expect(rows[3]).toMatchObject({ line: 5, phone: "+96530001234", duplicateOf: 2 });
  });

  it("reports header problems", () => {
    expect(parseCustomerCsv("").headerError).toBe("empty");
    expect(parseCustomerCsv("name\n").headerError).toBe("empty");
    expect(parseCustomerCsv("phone,email\n3000 1234,a@b.co").headerError).toBe("missingName");
    const big = ["name", ...Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => `C${i}`)].join("\n");
    expect(parseCustomerCsv(big).headerError).toBe("tooManyRows");
    const max = ["name", ...Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => `C${i}`)].join("\n");
    expect(parseCustomerCsv(max).rows).toHaveLength(IMPORT_MAX_ROWS);
  });
});

describe("customer form validation", () => {
  it("normalises Instagram handles and URLs", () => {
    expect(normalizeInstagram("@rose.kw")).toBe("rose.kw");
    expect(normalizeInstagram("https://www.instagram.com/rose.kw/?igsh=abc")).toBe("rose.kw");
    expect(normalizeInstagram("rose kw")).toBeNull();
    expect(normalizeInstagram("")).toBeNull();
  });

  it("parses a valid customer and normalises phone, email and Instagram", () => {
    const r = customerInputSchema.safeParse({
      name: "  سارة  ",
      phone: "3000 1234",
      instagram: "@sara.kw",
      email: " Sara@Example.com ",
      marketingConsent: true,
    });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({
      name: "سارة",
      phone: "+96530001234",
      instagram: "sara.kw",
      email: "sara@example.com",
      preferredLanguage: "ar",
      marketingConsent: true,
    });
  });

  it("returns field error keys", () => {
    const r = customerInputSchema.safeParse({ name: "", phone: "12", instagram: "a b", email: "x@" });
    expect(r.success).toBe(false);
    const issues = Object.fromEntries(r.error!.issues.map((i) => [i.path.join("."), i.message]));
    expect(issues).toMatchObject({ name: "requiredField", phone: "invalidPhone", instagram: "invalidInstagram", email: "invalidEmail" });
  });

  it("treats an address with only blank fields as empty", () => {
    expect(isEmptyAddress(null)).toBe(true);
    expect(isEmptyAddress({ area: " ", block: "" } as never)).toBe(true);
    expect(isEmptyAddress({ area: "salmiya" } as never)).toBe(false);
  });
});

describe("customer segments", () => {
  const today = "2026-12-15";
  const base: SegmentStats = {
    orderCount: 0,
    totalSpentMinor: 0,
    outstandingMinor: 0,
    firstOrderDate: null,
    lastOrderDate: null,
    createdDate: "2026-12-01",
  };

  it("falls back to defaults for missing or invalid rules", () => {
    expect(parseSegmentRules(null)).toEqual(DEFAULT_SEGMENT_RULES);
    expect(parseSegmentRules({ highValueMinor: -1, inactiveDays: 0, frequentOrders: 1.5 })).toEqual(DEFAULT_SEGMENT_RULES);
    expect(parseSegmentRules({ highValueMinor: 50_000, inactiveDays: 90, frequentOrders: 3 })).toEqual({
      highValueMinor: 50_000,
      inactiveDays: 90,
      frequentOrders: 3,
    });
  });

  it("computes the cut-off dates", () => {
    expect(segmentCutoffs(today, DEFAULT_SEGMENT_RULES)).toEqual({ newSince: "2026-11-15", inactiveBefore: "2026-10-16" });
  });

  it("a recently added customer with no orders has no segment", () => {
    expect(customerSegments(base, DEFAULT_SEGMENT_RULES, today)).toEqual([]);
  });

  it("first order within 30 days is new; boundaries are inclusive", () => {
    const s = { ...base, orderCount: 1, firstOrderDate: "2026-11-15", lastOrderDate: "2026-11-15" };
    expect(customerSegments(s, DEFAULT_SEGMENT_RULES, today)).toEqual(["new"]);
    expect(customerSegments({ ...s, firstOrderDate: "2026-11-14" }, DEFAULT_SEGMENT_RULES, today)).toEqual([]);
  });

  it("repeat, frequent, high value and balance", () => {
    const s = {
      ...base,
      orderCount: 5,
      totalSpentMinor: 100_000,
      outstandingMinor: 2_500,
      firstOrderDate: "2026-01-10",
      lastOrderDate: "2026-12-10",
    };
    expect(customerSegments(s, DEFAULT_SEGMENT_RULES, today)).toEqual(["repeat", "frequent", "high_value", "has_balance"]);
    expect(customerSegments({ ...s, orderCount: 4, totalSpentMinor: 99_999 }, DEFAULT_SEGMENT_RULES, today)).toEqual([
      "repeat",
      "has_balance",
    ]);
  });

  it("inactive uses the last order, or the date added when there are no orders", () => {
    const old = { ...base, orderCount: 1, firstOrderDate: "2026-09-01", lastOrderDate: "2026-10-15" };
    expect(customerSegments(old, DEFAULT_SEGMENT_RULES, today)).toEqual(["inactive"]);
    expect(customerSegments({ ...old, lastOrderDate: "2026-10-16" }, DEFAULT_SEGMENT_RULES, today)).toEqual([]);
    expect(customerSegments({ ...base, createdDate: "2026-01-01" }, DEFAULT_SEGMENT_RULES, today)).toEqual(["inactive"]);
  });
});

describe("team invitations", () => {
  it("accepts invitable roles only (never owner)", () => {
    expect(inviteSchema.safeParse({ email: " Sara@Example.com ", role: "sales" }).data).toEqual({ email: "sara@example.com", role: "sales" });
    expect(inviteSchema.safeParse({ email: "sara@example.com", role: "owner" }).success).toBe(false);
    expect(isInvitableRole("manager")).toBe(true);
    expect(isInvitableRole("owner")).toBe(false);
  });

  it("returns the invalidEmail key", () => {
    const r = inviteSchema.safeParse({ email: "not-an-email", role: "driver" });
    expect(r.error?.issues[0]).toMatchObject({ path: ["email"], message: "invalidEmail" });
  });

  it("checks the token shape before any lookup", () => {
    expect(isInviteToken("a".repeat(43))).toBe(true);
    expect(isInviteToken("A-_9".repeat(10) + "abc")).toBe(true);
    expect(isInviteToken("a".repeat(42))).toBe(false);
    expect(isInviteToken("a".repeat(42) + "=")).toBe(false);
    expect(isInviteToken(undefined)).toBe(false);
  });

  it("masks and compares emails", () => {
    expect(maskEmail("sara@example.com")).toBe("s***@example.com");
    expect(maskEmail("broken")).toBe("***");
    expect(sameEmail("Sara@Example.com ", "sara@example.com")).toBe(true);
    expect(sameEmail("a@b.co", "c@b.co")).toBe(false);
    expect(sameEmail(null, null)).toBe(false);
  });
});
