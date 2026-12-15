import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { buildXlsx, columnLetter, escapeXml, excelSerial, safeSheetName } from "@/lib/xlsx";

const read = (bytes: Uint8Array) => {
  const files = unzipSync(bytes);
  return (name: string) => strFromU8(files[name]!);
};

describe("xlsx writer", () => {
  it("names columns like Excel", () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(columnLetter)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });

  it("converts dates to Excel serial numbers", () => {
    expect(excelSerial(new Date(Date.UTC(1900, 0, 1)))).toBe(2);
    expect(excelSerial(new Date(Date.UTC(2026, 11, 1)))).toBe(46357);
  });

  it("escapes XML and drops characters XML cannot hold", () => {
    expect(escapeXml(`<a href="x">&\u0001</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });

  it("cleans and de-duplicates sheet names", () => {
    expect(safeSheetName("Sales: [Dec/2026]?")).toBe("Sales   Dec 2026");
    expect(safeSheetName("x".repeat(40))).toHaveLength(31);
    const file = read(buildXlsx([{ name: "Sales", rows: [] }, { name: "sales", rows: [] }, { name: "", rows: [] }]));
    expect(file("xl/workbook.xml")).toContain('name="Sales"');
    expect(file("xl/workbook.xml")).toContain('name="sales 2"');
    expect(file("xl/workbook.xml")).toContain('name="Sheet"');
  });

  it("writes text as inline strings, never formulas", () => {
    const file = read(buildXlsx([{ name: "S", rows: [[{ value: "=HYPERLINK(\"http://x\")" }, { value: "عربي" }]] }]));
    const sheet = file("xl/worksheets/sheet1.xml");
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain('t="inlineStr"');
    expect(sheet).toContain("=HYPERLINK(&quot;http://x&quot;)");
    expect(sheet).toContain("عربي");
  });

  it("registers every part in the package and reuses identical styles", () => {
    const style = { bold: true, numFmt: "#,##0.000" };
    const file = read(
      buildXlsx([
        { name: "A", rows: [[{ value: 1.5, style }, { value: 2, style }, { value: new Date(Date.UTC(2026, 0, 1)) }]], columnWidths: [20, 10] },
        { name: "B", rows: [[{ value: null }, { value: Number.NaN }]], rightToLeft: true, frozenRows: 2 },
      ]),
    );
    const types = file("[Content_Types].xml");
    expect(types).toContain("/xl/worksheets/sheet1.xml");
    expect(types).toContain("/xl/worksheets/sheet2.xml");
    expect(file("xl/_rels/workbook.xml.rels")).toContain('Target="styles.xml"');
    const styles = file("xl/styles.xml");
    // default + bold money + date
    expect(styles).toContain('<cellXfs count="3">');
    expect(styles).toContain('formatCode="yyyy-mm-dd"');
    const s1 = file("xl/worksheets/sheet1.xml");
    expect(s1).toContain('<col min="1" max="1" width="20" customWidth="1"/>');
    expect(s1.match(/ s="1"/g)).toHaveLength(2);
    const s2 = file("xl/worksheets/sheet2.xml");
    expect(s2).toContain('rightToLeft="1"');
    expect(s2).toContain('ySplit="2"');
    expect(s2).not.toContain("NaN");
  });
});
