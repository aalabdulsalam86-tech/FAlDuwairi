import { z } from "zod";
import { PAYMENT_METHODS, REFUND_REASONS } from "@/lib/finance/types";
import { moneyField, optionalText, uuidField } from "./common";

export function paymentInputSchema(currency: string) {
  return z
    .object({
      orderId: uuidField,
      kind: z.enum(["payment", "refund"]).default("payment"),
      amount: moneyField(currency, { required: true, positive: true }),
      method: z.enum(PAYMENT_METHODS),
      refundReason: z.enum(REFUND_REASONS).optional().nullable(),
      reference: optionalText(120),
      note: optionalText(500),
      paidAt: z
        .string()
        .optional()
        .nullable()
        .transform((v) => (v ? v : null))
        .refine((v) => v === null || !Number.isNaN(Date.parse(v)), "invalidDate"),
      idempotencyKey: z.string().uuid().optional().nullable(),
    })
    .superRefine((v, ctx) => {
      if (v.kind === "refund" && !v.refundReason) ctx.addIssue({ code: "custom", path: ["refundReason"], message: "requiredField" });
    });
}
export type PaymentInput = z.infer<ReturnType<typeof paymentInputSchema>>;
