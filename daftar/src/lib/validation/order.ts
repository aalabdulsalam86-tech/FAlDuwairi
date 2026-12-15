import { z } from "zod";
import { PAYMENT_METHODS } from "@/lib/finance/types";
import { GOVERNORATES } from "@/lib/kuwait/areas";
import { dateField, emptyToNull, moneyField, optionalText, optionalUuid, phoneField, requiredText } from "./common";

export const CHANNELS = ["instagram", "whatsapp", "tiktok", "snapchat", "website", "store", "storefront", "other"] as const;
export const PRIORITIES = ["normal", "high", "urgent"] as const;
export const FULFILLMENTS = ["delivery", "pickup", "none"] as const;
export const CREATE_STATUSES = ["draft", "pending", "confirmed"] as const;

export const addressSchema = z.object({
  governorate: z.preprocess(emptyToNull, z.enum(GOVERNORATES).nullable()),
  area: optionalText(80),
  block: optionalText(20),
  street: optionalText(80),
  avenue: optionalText(40),
  building: optionalText(40),
  floor: optionalText(20),
  apartment: optionalText(20),
  paciNumber: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.replace(/\D/g, "") : null))
    .refine((v) => v === null || /^\d{6,12}$/.test(v), "validation"),
  landmark: optionalText(200),
  mapsUrl: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : null))
    .refine((v) => v === null || /^https:\/\/\S+$/.test(v), "validation"),
  instructions: optionalText(500),
});
export type AddressInput = z.infer<typeof addressSchema>;

export function orderItemSchema(currency: string) {
  return z.object({
    productId: optionalUuid,
    variantId: optionalUuid,
    name: requiredText(200),
    options: optionalText(200),
    quantity: z.coerce.number().int("validation").min(1, "positiveNumber").max(100000),
    unitPrice: moneyField(currency, { required: true }),
    unitCost: moneyField(currency),
  });
}

export function orderInputSchema(currency: string) {
  return z.object({
    clientRequestId: optionalUuid,
    status: z.enum(CREATE_STATUSES).default("pending"),
    customerId: optionalUuid,
    customerName: optionalText(120),
    customerPhone: phoneField,
    channel: z.preprocess(emptyToNull, z.enum(CHANNELS).nullable()),
    priority: z.enum(PRIORITIES).default("normal"),
    orderDate: dateField,
    prepDate: dateField,
    deliveryDate: dateField,
    deliverySlot: optionalText(40),
    fulfillment: z.enum(FULFILLMENTS).default("none"),
    address: addressSchema.optional().nullable(),
    recipientName: optionalText(120),
    recipientPhone: phoneField,
    giftMessage: optionalText(500),
    isAnonymousGift: z.boolean().default(false),
    customerNotes: optionalText(2000),
    internalNotes: optionalText(2000),
    paymentLink: z
      .string()
      .optional()
      .nullable()
      .transform((v) => (v && v.trim() ? v.trim() : null))
      .refine((v) => v === null || /^https:\/\/\S+$/.test(v), "validation"),
    assignedTo: optionalUuid,
    driverId: optionalUuid,
    items: z.array(orderItemSchema(currency)).min(1, "requiredField").max(100),
    discount: moneyField(currency),
    deliveryFee: moneyField(currency),
    customizationCost: moneyField(currency),
    packagingCost: moneyField(currency),
    courierCost: moneyField(currency),
    processingFee: moneyField(currency),
    deposit: z
      .object({
        amount: moneyField(currency),
        method: z.preprocess((v) => (v === "" || v == null ? "cash" : v), z.enum(PAYMENT_METHODS)),
        reference: optionalText(100),
      })
      .optional()
      .nullable(),
  });
}

export type OrderInput = z.infer<ReturnType<typeof orderInputSchema>>;
export type OrderInputRaw = z.input<ReturnType<typeof orderInputSchema>>;

export const STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  draft: ["pending", "confirmed", "cancelled"],
  pending: ["confirmed", "cancelled"],
  confirmed: ["preparing", "ready", "out_for_delivery", "completed", "cancelled"],
  preparing: ["ready", "out_for_delivery", "completed", "cancelled"],
  ready: ["out_for_delivery", "completed", "cancelled"],
  out_for_delivery: ["completed", "ready", "cancelled"],
  completed: ["returned"],
  cancelled: ["pending"],
  returned: [],
};

export function canTransition(from: string, to: string): boolean {
  return STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

/** Orders whose items and amounts may still be edited. */
export const EDITABLE_STATUSES = ["draft", "pending", "confirmed", "preparing", "ready"] as const;
