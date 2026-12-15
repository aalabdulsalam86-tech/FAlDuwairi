import { describe, expect, it } from "vitest";
import {
  calculateOperatingProfit,
  calculateOrderAmounts,
  calculateOrderProfit,
  FinanceError,
  markupPercent,
  marginPercent,
  percentChange,
  priceForMargin,
  priceForMarkup,
  summarizePayments,
  unitEconomics,
  type PaymentRecord,
} from "@/lib/finance";
import { parseMoney } from "@/lib/money";

const kd = (s: string) => parseMoney(s)!;
const pay = (amount: string, extra: Partial<PaymentRecord> = {}): PaymentRecord => ({
  kind: "payment",
  amountMinor: kd(amount),
  status: "succeeded",
  ...extra,
});
const refund = (amount: string, reason: PaymentRecord["refundReason"], extra: Partial<PaymentRecord> = {}): PaymentRecord => ({
  kind: "refund",
  amountMinor: kd(amount),
  status: "succeeded",
  refundReason: reason,
  ...extra,
});

describe("acceptance test: perfume order (spec §18)", () => {
  const amounts = calculateOrderAmounts({
    items: [{ quantity: 3, unitPriceMinor: kd("10.000"), unitCostMinor: kd("4.000") }],
    discountMinor: kd("2.000"),
    deliveryFeeMinor: kd("2.000"),
    courierCostMinor: kd("1.500"),
    packagingCostMinor: kd("1.000"),
    processingFeeMinor: kd("0.500"),
  });

  it("computes order amounts", () => {
    expect(amounts.subtotalMinor).toBe(kd("30.000"));
    expect(amounts.discountMinor).toBe(kd("2.000"));
    expect(amounts.deliveryFeeMinor).toBe(kd("2.000"));
    expect(amounts.totalMinor).toBe(kd("30.000"));
    expect(amounts.cogsMinor).toBe(kd("12.000"));
    expect(amounts.cogsComplete).toBe(true);
    expect(amounts.directCostsMinor).toBe(kd("3.000"));
  });

  it("tracks the deposit and outstanding balance", () => {
    const s = summarizePayments({ totalMinor: amounts.totalMinor, status: "confirmed", payments: [pay("10.000")] });
    expect(s.paidMinor).toBe(kd("10.000"));
    expect(s.outstandingMinor).toBe(kd("20.000"));
    expect(s.paymentStatus).toBe("partially_paid");
  });

  it("computes profit after completion", () => {
    const s = summarizePayments({ totalMinor: amounts.totalMinor, status: "completed", payments: [pay("10.000"), pay("20.000")] });
    expect(s.paymentStatus).toBe("paid");
    expect(s.outstandingMinor).toBe(0);
    const p = calculateOrderProfit({
      totalMinor: amounts.totalMinor,
      taxMinor: amounts.taxMinor,
      allowanceMinor: s.allowanceMinor,
      cogsMinor: amounts.cogsMinor,
      cogsComplete: amounts.cogsComplete,
      directCostsMinor: amounts.directCostsMinor,
    });
    expect(p.netSalesMinor).toBe(kd("30.000"));
    expect(p.grossProfitMinor).toBe(kd("18.000"));
    expect(p.contributionMinor).toBe(kd("15.000"));
    expect(p.estimated).toBe(false);
  });
});

describe("order amounts", () => {
  it("handles several items and customisation cost", () => {
    const a = calculateOrderAmounts({
      items: [
        { quantity: 2, unitPriceMinor: kd("6.000"), unitCostMinor: kd("2.250") },
        { quantity: 1, unitPriceMinor: kd("25.000"), unitCostMinor: kd("9.000") },
      ],
      customizationCostMinor: kd("1.750"),
    });
    expect(a.subtotalMinor).toBe(kd("37.000"));
    expect(a.cogsMinor).toBe(kd("15.250"));
  });
  it("never treats a missing cost as zero", () => {
    const a = calculateOrderAmounts({
      items: [
        { quantity: 1, unitPriceMinor: kd("10.000"), unitCostMinor: null },
        { quantity: 1, unitPriceMinor: kd("5.000"), unitCostMinor: kd("2.000") },
      ],
    });
    expect(a.cogsComplete).toBe(false);
    expect(a.missingCostItems).toBe(1);
    const p = calculateOrderProfit({ ...a, allowanceMinor: 0 });
    expect(p.estimated).toBe(true);
  });
  it("rejects invalid orders", () => {
    expect(() => calculateOrderAmounts({ items: [] })).toThrow(FinanceError);
    expect(() => calculateOrderAmounts({ items: [{ quantity: 0, unitPriceMinor: 1000, unitCostMinor: null }] })).toThrow(
      FinanceError,
    );
    expect(() => calculateOrderAmounts({ items: [{ quantity: 1.5, unitPriceMinor: 1000, unitCostMinor: null }] })).toThrow();
    expect(() =>
      calculateOrderAmounts({ items: [{ quantity: 1, unitPriceMinor: 1000, unitCostMinor: null }], discountMinor: 1001 }),
    ).toThrow(FinanceError);
    expect(() => calculateOrderAmounts({ items: [{ quantity: 1, unitPriceMinor: -1, unitCostMinor: null }] })).toThrow(
      FinanceError,
    );
  });
  it("keeps pass-through tax out of net sales", () => {
    const a = calculateOrderAmounts({ items: [{ quantity: 1, unitPriceMinor: 10000, unitCostMinor: 4000 }], taxMinor: 500 });
    expect(a.totalMinor).toBe(10500);
    expect(calculateOrderProfit({ ...a, allowanceMinor: 0 }).netSalesMinor).toBe(10000);
  });
});

describe("payment status", () => {
  const total = kd("30.000");
  const summary = (payments: PaymentRecord[], status: Parameters<typeof summarizePayments>[0]["status"] = "confirmed") =>
    summarizePayments({ totalMinor: total, status, payments });

  it("unpaid, partial, paid", () => {
    expect(summary([]).paymentStatus).toBe("unpaid");
    expect(summary([]).outstandingMinor).toBe(total);
    expect(summary([pay("5.000"), pay("7.500")]).paymentStatus).toBe("partially_paid");
    expect(summary([pay("5.000"), pay("7.500")]).outstandingMinor).toBe(kd("17.500"));
    expect(summary([pay("30.000")]).paymentStatus).toBe("paid");
  });
  it("ignores failed, pending and voided records", () => {
    expect(summary([pay("30.000", { status: "failed" })]).paymentStatus).toBe("unpaid");
    expect(summary([pay("30.000", { status: "voided" }), pay("10.000")]).paidMinor).toBe(kd("10.000"));
    expect(summary([pay("30.000", { status: "pending" })]).outstandingMinor).toBe(total);
  });
  it("overpayment and refund of the overpayment", () => {
    const over = summary([pay("35.000")]);
    expect(over.paymentStatus).toBe("overpaid");
    expect(over.outstandingMinor).toBe(kd("-5.000"));
    const fixed = summary([pay("35.000"), refund("5.000", "overpayment")]);
    expect(fixed.paymentStatus).toBe("paid");
    expect(fixed.outstandingMinor).toBe(0);
    expect(fixed.allowanceMinor).toBe(0);
  });
  it("partial refund for a return reduces the amount due and the sale", () => {
    const s = summary([pay("30.000"), refund("10.000", "return")], "completed");
    expect(s.paymentStatus).toBe("partially_refunded");
    expect(s.allowanceMinor).toBe(kd("10.000"));
    expect(s.amountDueMinor).toBe(kd("20.000"));
    expect(s.outstandingMinor).toBe(0);
    const p = calculateOrderProfit({
      totalMinor: total,
      taxMinor: 0,
      allowanceMinor: s.allowanceMinor,
      cogsMinor: kd("12.000"),
      cogsComplete: true,
      directCostsMinor: 0,
    });
    expect(p.netSalesMinor).toBe(kd("20.000"));
    expect(p.grossProfitMinor).toBe(kd("8.000"));
  });
  it("full refund", () => {
    const s = summary([pay("30.000"), refund("30.000", "return")], "returned");
    expect(s.paymentStatus).toBe("refunded");
    expect(s.outstandingMinor).toBe(0);
  });
  it("cancelled order with a deposit still held shows money owed back", () => {
    const s = summary([pay("10.000")], "cancelled");
    expect(s.amountDueMinor).toBe(0);
    expect(s.outstandingMinor).toBe(kd("-10.000"));
    expect(s.paymentStatus).toBe("overpaid");
    const done = summary([pay("10.000"), refund("10.000", "cancellation")], "cancelled");
    expect(done.paymentStatus).toBe("refunded");
    expect(done.outstandingMinor).toBe(0);
  });
  it("cancelled order without payment owes nothing", () => {
    const s = summary([], "cancelled");
    expect(s.outstandingMinor).toBe(0);
    expect(s.paymentStatus).toBe("unpaid");
  });
});

describe("ratios and pricing", () => {
  it("separates margin from markup", () => {
    // price 10, cost 6: margin 40%, markup 66.7%
    expect(marginPercent(kd("4.000"), kd("10.000"))).toBe(40);
    expect(markupPercent(kd("10.000"), kd("6.000"))).toBe(66.7);
    expect(unitEconomics(kd("10.000"), kd("6.000"))).toEqual({
      grossProfitMinor: kd("4.000"),
      marginPercent: 40,
      markupPercent: 66.7,
    });
  });
  it("handles zero denominators", () => {
    expect(marginPercent(100, 0)).toBeNull();
    expect(markupPercent(100, 0)).toBeNull();
    expect(markupPercent(100, null)).toBeNull();
    expect(unitEconomics(100, null).grossProfitMinor).toBeNull();
    expect(percentChange(10, 0)).toBeNull();
  });
  it("percentage change", () => {
    expect(percentChange(118, 100)).toBe(18);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(-20, -10)).toBe(-100);
    expect(percentChange(1, 3)).toBe(-66.7);
  });
  it("price for a target margin", () => {
    // cost 6 KD, 40% margin => 10 KD
    expect(priceForMargin({ unitCostMinor: kd("6.000"), marginBasisPoints: 4000 })).toBe(kd("10.000"));
    // cost 6 + 2.5% fee, 40% margin => 6 / 0.575 = 10.43478 -> 10.435
    expect(priceForMargin({ unitCostMinor: kd("6.000"), marginBasisPoints: 4000, feeBasisPoints: 250 })).toBe(kd("10.435"));
    expect(() => priceForMargin({ unitCostMinor: 1000, marginBasisPoints: 10000 })).toThrow(FinanceError);
    expect(priceForMarkup(kd("6.000"), 5000)).toBe(kd("9.000"));
  });
  it("operating profit", () => {
    expect(calculateOperatingProfit({ grossProfitMinor: 18000, orderDirectCostsMinor: 3000, operatingExpensesMinor: 5000 })).toBe(
      10000,
    );
  });
});
