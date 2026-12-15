import { assertMinor, applyBasisPoints, divRound, multiplyMinor, sumMinor } from "@/lib/money";
import {
  ALLOWANCE_REASONS,
  type OrderStatus,
  type PaymentRecord,
  type PaymentStatus,
} from "./types";

export * from "./types";

export class FinanceError extends Error {
  constructor(
    public readonly code:
      | "NEGATIVE_AMOUNT"
      | "INVALID_QUANTITY"
      | "DISCOUNT_EXCEEDS_SUBTOTAL"
      | "NO_ITEMS"
      | "INVALID_MARGIN",
    message?: string,
  ) {
    super(message ?? code);
    this.name = "FinanceError";
  }
}

export interface OrderLineInput {
  quantity: number;
  unitPriceMinor: number;
  /** null = cost unknown. Unknown is never treated as zero. */
  unitCostMinor: number | null;
}

export interface OrderAmountsInput {
  items: OrderLineInput[];
  discountMinor?: number;
  /** What the customer is charged for delivery (revenue). */
  deliveryFeeMinor?: number;
  /** Pass-through tax charged to the customer (not revenue). */
  taxMinor?: number;
  /** Production cost of customisation; part of cost of goods sold. */
  customizationCostMinor?: number | null;
  packagingCostMinor?: number | null;
  /** What the business actually pays the courier. */
  courierCostMinor?: number | null;
  processingFeeMinor?: number | null;
}

export interface OrderLineAmounts {
  lineSubtotalMinor: number;
  lineCostMinor: number | null;
}

export interface OrderAmounts {
  lines: OrderLineAmounts[];
  subtotalMinor: number;
  discountMinor: number;
  deliveryFeeMinor: number;
  taxMinor: number;
  totalMinor: number;
  /** Known cost of goods: item costs + customisation. Incomplete when any item cost is unknown. */
  cogsMinor: number;
  cogsComplete: boolean;
  /** Items whose cost is unknown. */
  missingCostItems: number;
  /** Packaging + courier + payment processing for this order. */
  directCostsMinor: number;
}

function nonNegative(value: number | null | undefined): number {
  const v = value ?? 0;
  assertMinor(v);
  if (v < 0) throw new FinanceError("NEGATIVE_AMOUNT");
  return v;
}

/**
 * Item subtotal = quantity × unit price; order subtotal = Σ items;
 * total = subtotal − discount + delivery fee + tax.
 */
export function calculateOrderAmounts(input: OrderAmountsInput): OrderAmounts {
  if (input.items.length === 0) throw new FinanceError("NO_ITEMS");
  const lines = input.items.map((item): OrderLineAmounts => {
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) throw new FinanceError("INVALID_QUANTITY");
    const price = nonNegative(item.unitPriceMinor);
    const lineSubtotalMinor = multiplyMinor(price, item.quantity);
    const lineCostMinor =
      item.unitCostMinor === null || item.unitCostMinor === undefined
        ? null
        : multiplyMinor(nonNegative(item.unitCostMinor), item.quantity);
    return { lineSubtotalMinor, lineCostMinor };
  });
  const subtotalMinor = sumMinor(lines.map((l) => l.lineSubtotalMinor));
  const discountMinor = nonNegative(input.discountMinor);
  if (discountMinor > subtotalMinor) throw new FinanceError("DISCOUNT_EXCEEDS_SUBTOTAL");
  const deliveryFeeMinor = nonNegative(input.deliveryFeeMinor);
  const taxMinor = nonNegative(input.taxMinor);
  const totalMinor = subtotalMinor - discountMinor + deliveryFeeMinor + taxMinor;

  const missingCostItems = lines.filter((l) => l.lineCostMinor === null).length;
  const knownItemCost = sumMinor(lines.map((l) => l.lineCostMinor ?? 0));
  const cogsMinor = knownItemCost + nonNegative(input.customizationCostMinor);
  const directCostsMinor =
    nonNegative(input.packagingCostMinor) + nonNegative(input.courierCostMinor) + nonNegative(input.processingFeeMinor);

  return {
    lines,
    subtotalMinor,
    discountMinor,
    deliveryFeeMinor,
    taxMinor,
    totalMinor,
    cogsMinor,
    cogsComplete: missingCostItems === 0,
    missingCostItems,
    directCostsMinor,
  };
}

export interface PaymentSummaryInput {
  totalMinor: number;
  status: OrderStatus;
  payments: PaymentRecord[];
}

export interface PaymentSummary {
  paidMinor: number;
  refundedMinor: number;
  /** Refunds that are sales allowances (returns, compensation). */
  allowanceMinor: number;
  netCollectedMinor: number;
  /** What the customer owes in total after allowances (0 for cancelled/returned orders). */
  amountDueMinor: number;
  /** amountDue − netCollected. Negative means the business owes the customer money back. */
  outstandingMinor: number;
  paymentStatus: PaymentStatus;
}

/**
 * Net collected = successful payments − successful refunds.
 * Outstanding = adjusted amount due − net collected.
 * Payment status is derived only from recorded transactions.
 */
export function summarizePayments(input: PaymentSummaryInput): PaymentSummary {
  let paidMinor = 0;
  let refundedMinor = 0;
  let allowanceMinor = 0;
  for (const p of input.payments) {
    if (p.status !== "succeeded") continue;
    const amount = nonNegative(p.amountMinor);
    if (p.kind === "payment") paidMinor += amount;
    else {
      refundedMinor += amount;
      if (p.refundReason && ALLOWANCE_REASONS.includes(p.refundReason)) allowanceMinor += amount;
    }
  }
  const total = nonNegative(input.totalMinor);
  allowanceMinor = Math.min(allowanceMinor, total);
  const netCollectedMinor = paidMinor - refundedMinor;
  const closedWithoutSale = input.status === "cancelled" || input.status === "returned";
  const amountDueMinor = closedWithoutSale ? 0 : total - allowanceMinor;
  const outstandingMinor = amountDueMinor - netCollectedMinor;

  let paymentStatus: PaymentStatus;
  if (paidMinor === 0) paymentStatus = "unpaid";
  else if (netCollectedMinor > amountDueMinor) paymentStatus = "overpaid";
  else if (refundedMinor > 0 && netCollectedMinor <= 0) paymentStatus = "refunded";
  else if (netCollectedMinor === amountDueMinor) paymentStatus = allowanceMinor > 0 ? "partially_refunded" : "paid";
  else if (refundedMinor > 0) paymentStatus = "partially_refunded";
  else paymentStatus = "partially_paid";

  return {
    paidMinor,
    refundedMinor,
    allowanceMinor,
    netCollectedMinor,
    amountDueMinor,
    outstandingMinor,
    paymentStatus,
  };
}

export interface OrderProfitInput {
  totalMinor: number;
  taxMinor: number;
  allowanceMinor: number;
  cogsMinor: number;
  cogsComplete: boolean;
  directCostsMinor: number;
}

export interface OrderProfit {
  /** Merchandise + delivery revenue − discounts − allowances, excluding pass-through tax. */
  netSalesMinor: number;
  grossProfitMinor: number;
  /** Gross profit − packaging, courier and processing costs of this order. */
  contributionMinor: number;
  /** True when some product costs are unknown, so profit is an estimate. */
  estimated: boolean;
}

/** Per-order profit. Only completed orders are recognised as sales (see FINANCIAL_RULES.md). */
export function calculateOrderProfit(input: OrderProfitInput): OrderProfit {
  const netSalesMinor = input.totalMinor - input.taxMinor - input.allowanceMinor;
  const grossProfitMinor = netSalesMinor - input.cogsMinor;
  return {
    netSalesMinor,
    grossProfitMinor,
    contributionMinor: grossProfitMinor - input.directCostsMinor,
    estimated: !input.cogsComplete,
  };
}

export interface OperatingProfitInput {
  grossProfitMinor: number;
  orderDirectCostsMinor: number;
  operatingExpensesMinor: number;
}

/** Operating profit = gross profit − order direct costs − operating expenses (stock purchases excluded). */
export function calculateOperatingProfit(input: OperatingProfitInput): number {
  return input.grossProfitMinor - input.orderDirectCostsMinor - input.operatingExpensesMinor;
}

/** Percentage change rounded to one decimal; null when there is no previous value to compare. */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  const pct = divRound((current - previous) * 1000, Math.abs(previous));
  return pct / 10;
}

/** Gross margin % = profit / sales × 100, one decimal; null when sales are zero or negative. */
export function marginPercent(profitMinor: number, salesMinor: number): number | null {
  if (salesMinor <= 0) return null;
  return divRound(profitMinor * 1000, salesMinor) / 10;
}

/** Markup % = (price − cost) / cost × 100, one decimal; null when the cost is zero or unknown. */
export function markupPercent(priceMinor: number, costMinor: number | null): number | null {
  if (costMinor === null || costMinor <= 0) return null;
  return divRound((priceMinor - costMinor) * 1000, costMinor) / 10;
}

export interface UnitEconomics {
  grossProfitMinor: number | null;
  marginPercent: number | null;
  markupPercent: number | null;
}

export function unitEconomics(priceMinor: number, costMinor: number | null): UnitEconomics {
  if (costMinor === null) return { grossProfitMinor: null, marginPercent: null, markupPercent: null };
  const profit = priceMinor - costMinor;
  return {
    grossProfitMinor: profit,
    marginPercent: marginPercent(profit, priceMinor),
    markupPercent: markupPercent(priceMinor, costMinor),
  };
}

export interface PriceForMarginInput {
  /** Product + packaging + any other per-unit costs. */
  unitCostMinor: number;
  /** Desired margin on the selling price, in basis points (3000 = 30%). */
  marginBasisPoints: number;
  /** Payment processing fee as a share of price, in basis points (250 = 2.5%). */
  feeBasisPoints?: number;
  /** Fixed per-sale costs not charged to the customer (e.g. courier). */
  fixedCostMinor?: number;
}

/**
 * Selling price so that (price − costs − fee% × price) / price = margin.
 * price = costs / (1 − margin − fee%). Rounded up to the next minor unit so the margin is met.
 */
export function priceForMargin(input: PriceForMarginInput): number {
  const cost = nonNegative(input.unitCostMinor) + nonNegative(input.fixedCostMinor);
  const fee = input.feeBasisPoints ?? 0;
  const denominatorBp = 10_000 - input.marginBasisPoints - fee;
  if (!Number.isSafeInteger(input.marginBasisPoints) || input.marginBasisPoints < 0 || denominatorBp <= 0) {
    throw new FinanceError("INVALID_MARGIN");
  }
  const numerator = BigInt(cost) * 10_000n;
  const denominator = BigInt(denominatorBp);
  const price = (numerator + denominator - 1n) / denominator;
  return Number(price);
}

/** Selling price for a markup on cost (5000 bp = 50% markup). */
export function priceForMarkup(costMinor: number, markupBasisPoints: number): number {
  return nonNegative(costMinor) + applyBasisPoints(costMinor, markupBasisPoints);
}
