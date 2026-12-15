import { strToU8, zipSync } from "fflate";

/**
 * Minimal XLSX (Office Open XML) writer for report exports.
 * Supports what the exports need and nothing more: several sheets, text/number/date cells, bold/italic/size/colour,
 * a solid fill, thin top/bottom borders, number formats, column widths, right-to-left sheets and frozen header rows.
 * Text is written as inline strings, so cell text is never interpreted as a formula.
 */

export interface XlsxStyle {
  bold?: boolean;
  italic?: boolean;
  /** Font size in points (default 11). */
  size?: number;
  /** ARGB, e.g. "FF64716C". */
  color?: string;
  /** Solid background, ARGB. */
  fill?: string;
  /** Thin border above the cell; a string sets its ARGB colour. */
  borderTop?: boolean | string;
  /** Thin border below the cell; a string sets its ARGB colour. */
  borderBottom?: boolean | string;
  /** Excel number format code, e.g. "#,##0.000" or "yyyy-mm-dd". */
  numFmt?: string;
}

export type XlsxValue = string | number | Date | null | undefined;

export interface XlsxCell {
  value: XlsxValue;
  style?: XlsxStyle;
}

export interface XlsxSheet {
  name: string;
  rows: XlsxCell[][];
  /** Column widths in characters, by column index. */
  columnWidths?: number[];
  rightToLeft?: boolean;
  /** Number of rows kept visible at the top while scrolling. */
  frozenRows?: number;
}

const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;
const INVALID_SHEET_CHARS = /[[\]:*?/\\]/g;

// XML 1.0 forbids most control characters; drop them rather than produce an unreadable file.
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

export function escapeXml(value: string): string {
  return value
    .replace(INVALID_XML, "")
    .replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/** "A", "B", ..., "Z", "AA", ... for a 0-based column index. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Excel serial date (days since 1899-12-30, UTC). */
export function excelSerial(date: Date): number {
  return (date.getTime() - EXCEL_EPOCH_MS) / DAY_MS;
}

/** Valid, unique-free sheet name: no []:*?/\ and at most 31 characters. */
export function safeSheetName(name: string): string {
  return name.replace(INVALID_SHEET_CHARS, " ").trim().slice(0, 31) || "Sheet";
}

class StyleTable {
  private fonts: string[] = ['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'];
  private fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private borders: string[] = ["<border><left/><right/><top/><bottom/><diagonal/></border>"];
  private numFmts: string[] = [];
  private xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private xfIndex = new Map<string, number>([["0/0/0/0", 0]]);

  private indexOf(list: string[], xml: string): number {
    const i = list.indexOf(xml);
    if (i >= 0) return i;
    list.push(xml);
    return list.length - 1;
  }

  /** Index into cellXfs for a style (0 = default). */
  id(style: XlsxStyle | undefined): number {
    if (!style) return 0;
    const fontXml =
      style.bold || style.italic || style.size || style.color
        ? `<font>${style.bold ? "<b/>" : ""}${style.italic ? "<i/>" : ""}<sz val="${style.size ?? 11}"/>${
            style.color ? `<color rgb="${escapeXml(style.color)}"/>` : ""
          }<name val="Calibri"/><family val="2"/></font>`
        : null;
    const fontId = fontXml ? this.indexOf(this.fonts, fontXml) : 0;
    const fillId = style.fill
      ? this.indexOf(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${escapeXml(style.fill)}"/><bgColor indexed="64"/></patternFill></fill>`)
      : 0;
    const side = (name: "top" | "bottom", v: boolean | string | undefined) =>
      v ? `<${name} style="thin">${typeof v === "string" ? `<color rgb="${escapeXml(v)}"/>` : '<color auto="1"/>'}</${name}>` : `<${name}/>`;
    const borderId =
      style.borderTop || style.borderBottom
        ? this.indexOf(this.borders, `<border><left/><right/>${side("top", style.borderTop)}${side("bottom", style.borderBottom)}<diagonal/></border>`)
        : 0;
    const numFmtId = style.numFmt ? 164 + this.indexOf(this.numFmts, style.numFmt) : 0;
    const key = `${numFmtId}/${fontId}/${fillId}/${borderId}`;
    const existing = this.xfIndex.get(key);
    if (existing !== undefined) return existing;
    const applies = [
      numFmtId ? ' applyNumberFormat="1"' : "",
      fontId ? ' applyFont="1"' : "",
      fillId ? ' applyFill="1"' : "",
      borderId ? ' applyBorder="1"' : "",
    ].join("");
    this.xfs.push(`<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${applies}/>`);
    this.xfIndex.set(key, this.xfs.length - 1);
    return this.xfs.length - 1;
  }

  xml(): string {
    const numFmts = this.numFmts.length
      ? `<numFmts count="${this.numFmts.length}">${this.numFmts
          .map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escapeXml(code)}"/>`)
          .join("")}</numFmts>`
      : "";
    return (
      `${XML_HEAD}<styleSheet xmlns="${MAIN_NS}">${numFmts}` +
      `<fonts count="${this.fonts.length}">${this.fonts.join("")}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join("")}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join("")}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join("")}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      "</styleSheet>"
    );
  }
}

function cellXml(ref: string, cell: XlsxCell, styles: StyleTable): string {
  const { value } = cell;
  const isDate = value instanceof Date && !Number.isNaN(value.getTime());
  // Dates need a date format to display as dates.
  const style = isDate && !cell.style?.numFmt ? { ...cell.style, numFmt: "yyyy-mm-dd" } : cell.style;
  const s = styles.id(style);
  const sAttr = s ? ` s="${s}"` : "";
  if (value === null || value === undefined || value === "" || (value instanceof Date && !isDate)) {
    return s ? `<c r="${ref}"${sAttr}/>` : "";
  }
  if (isDate) return `<c r="${ref}"${sAttr}><v>${excelSerial(value as Date)}</v></c>`;
  if (typeof value === "number") {
    return Number.isFinite(value) ? `<c r="${ref}"${sAttr}><v>${value}</v></c>` : `<c r="${ref}"${sAttr}/>`;
  }
  return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`;
}

function sheetXml(sheet: XlsxSheet, styles: StyleTable): string {
  const frozen = sheet.frozenRows && sheet.frozenRows > 0 ? sheet.frozenRows : 0;
  const pane = frozen
    ? `<pane ySplit="${frozen}" topLeftCell="A${frozen + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${frozen + 1}" sqref="A${frozen + 1}"/>`
    : "";
  const views = `<sheetViews><sheetView workbookViewId="0"${sheet.rightToLeft ? ' rightToLeft="1"' : ""}>${pane}</sheetView></sheetViews>`;
  const widths = sheet.columnWidths ?? [];
  const cols = widths.length
    ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const rows = sheet.rows
    .map((row, r) => {
      const cells = row.map((cell, c) => cellXml(`${columnLetter(c)}${r + 1}`, cell, styles)).join("");
      return cells ? `<row r="${r + 1}">${cells}</row>` : "";
    })
    .join("");
  return `${XML_HEAD}<worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">${views}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${rows}</sheetData></worksheet>`;
}

/** Builds the .xlsx file. Sheet names are sanitised and made unique. */
export function buildXlsx(sheets: XlsxSheet[]): Uint8Array {
  const list = sheets.length ? sheets : [{ name: "Sheet", rows: [] }];
  const styles = new StyleTable();
  const used = new Set<string>();
  const names = list.map((s) => {
    const base = safeSheetName(s.name);
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 27)} ${i}`;
    used.add(name.toLowerCase());
    return name;
  });

  const files: Record<string, Uint8Array> = {};
  list.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheet, styles));
  });
  files["[Content_Types].xml"] = strToU8(
    `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      list
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join("") +
      "</Types>",
  );
  files["_rels/.rels"] = strToU8(
    `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  files["xl/workbook.xml"] = strToU8(
    `${XML_HEAD}<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}"><bookViews><workbookView/></bookViews><sheets>` +
      names.map((name, i) => `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") +
      "</sheets></workbook>",
  );
  files["xl/_rels/workbook.xml.rels"] = strToU8(
    `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
      `<Relationship Id="rId${list.length + 1}" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`,
  );
  // Styles are complete only after every sheet has been rendered.
  files["xl/styles.xml"] = strToU8(styles.xml());
  return zipSync(files, { level: 6, mtime: new Date("2026-01-01T00:00:00Z") });
}
