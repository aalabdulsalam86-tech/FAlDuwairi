import { z } from "zod";
import { dateField, moneyField, optionalText, optionalUuid, phoneField, requiredText } from "./common";

export const QUOTATION_STATUSES = ["draft", "sent", "accepted", "declined", "expired", "converted"] as const;
export type QuotationStatusValue = (typeof QUOTATION_STATUSES)[number];

/** Stored statuses whose items and amounts may still be edited. */
export const EDITABLE_QUOTATION_STATUSES = ["draft", "sent", "declined"] as const;

export function quotationItemSchema(currency: string) {
  return z.object({
    productId: optionalUuid,
    name: requiredText(200),
    quantity: z.coerce.number().int("validation").min(1, "positiveNumber").max(100000),
    unitPrice: moneyField(currency, { required: true }),
  });
}

export function quotationInputSchema(currency: string) {
  return z.object({
    customerId: optionalUuid,
    customerName: optionalText(120),
    customerPhone: phoneField,
    validUntil: dateField,
    notes: optionalText(2000),
    items: z.array(quotationItemSchema(currency)).min(1, "requiredField").max(100),
    discount: moneyField(currency),
    deliveryFee: moneyField(currency),
  });
}

export type QuotationInput = z.infer<ReturnType<typeof quotationInputSchema>>;

/** Raw form values (strings), as the quotation form keeps them. */
export interface QuotationFormValues {
  customerId: string;
  customerName: string;
  customerPhone: string;
  validUntil: string;
  notes: string;
  items: { productId: string; name: string; quantity: string; unitPrice: string }[];
  discount: string;
  deliveryFee: string;
}

export const quotationDecisionSchema = z.enum(["accepted", "declined"]);
