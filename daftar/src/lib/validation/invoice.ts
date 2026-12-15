import { z } from "zod";
import { requiredText } from "./common";

export const INVOICE_FILTER_STATUSES = ["issued", "paid", "void"] as const;

/** Reason required to void (or re-issue) an invoice; kept on the voided record. */
export const voidReasonSchema = requiredText(300);

/** Public link lifetime chosen by the merchant: never, or a number of days. */
export const LINK_EXPIRY_OPTIONS = ["never", "7", "30", "90"] as const;
export const linkExpirySchema = z.enum(LINK_EXPIRY_OPTIONS).transform((v) => (v === "never" ? null : Number(v)));

export const publicResourceSchema = z.enum(["invoice", "order", "quotation"]);

/** Stands in for a customer link in a prepared WhatsApp message until the link exists (replaced on the client). */
export const LINK_PLACEHOLDER = "__DAFTAR_PUBLIC_LINK__";
