import arMessages from "../../../messages/ar";
import enMessages from "../../../messages/en";

/** The app's own message catalogues, so selectors use the exact strings users see (no guessing). */
export const ar = arMessages;
export const en = enMessages;

/** Fills simple ICU placeholders ("تم حفظ الطلب {number}"). Plural/select messages are not supported. */
export function fmt(message: string, values: Record<string, string | number>): string {
  return message.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

/** Arabic money display as rendered by <Money> for KWD: "1,250.500 د.ك" (Latin digits, 3 decimals). */
export function kd(amount: string): string {
  return `${amount} د.ك`;
}

/** Regex that matches one literal string (for getByText/getByRole with exact substrings). */
export function literal(text: string, flags = ""): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), flags);
}
