import { describe, expect, it } from "vitest";
import { orderInputSchema } from "@/lib/validation/order";
import { paymentInputSchema } from "@/lib/validation/payment";

describe("order input schema", () => {
  const schema = orderInputSchema("KWD");

  it("accepts a minimal order with optional amounts omitted", () => {
    const r = schema.safeParse({ items: [{ name: "عطر", quantity: "1", unitPrice: "10.000" }] });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.discount).toBeNull();
      expect(r.data.items[0]!.unitCost).toBeNull();
      expect(r.data.items[0]!.unitPrice).toBe(10000);
      expect(r.data.status).toBe("pending");
    }
  });

  it("treats empty form strings as empty values", () => {
    const r = schema.safeParse({
      channel: "",
      address: { governorate: "", area: "" },
      deposit: { amount: "", method: "", reference: "" },
      items: [{ name: "x", quantity: "2", unitPrice: "1.250", unitCost: "" }],
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.channel).toBeNull();
      expect(r.data.deposit?.method).toBe("cash");
      expect(r.data.deposit?.amount).toBeNull();
    }
  });

  it("rejects bad amounts, fractional quantities and non-https links", () => {
    expect(schema.safeParse({ items: [{ name: "x", quantity: "1", unitPrice: "1.2345" }] }).success).toBe(false);
    expect(schema.safeParse({ items: [{ name: "x", quantity: "1.5", unitPrice: "1" }] }).success).toBe(false);
    expect(schema.safeParse({ items: [{ name: "x", quantity: "1", unitPrice: "1" }], paymentLink: "http://pay.example" }).success).toBe(false);
    expect(schema.safeParse({ items: [] }).success).toBe(false);
  });
});

describe("payment input schema", () => {
  const schema = paymentInputSchema("KWD");
  const orderId = "0b6f6a54-4d0a-4f6e-9a55-2f1f3b0e9b11";

  it("requires a reason for refunds and a positive amount", () => {
    expect(schema.safeParse({ orderId, kind: "refund", amount: "1.000", method: "cash" }).success).toBe(false);
    expect(schema.safeParse({ orderId, kind: "refund", amount: "1.000", method: "cash", refundReason: "return" }).success).toBe(true);
    expect(schema.safeParse({ orderId, kind: "payment", amount: "0", method: "cash" }).success).toBe(false);
  });
});
