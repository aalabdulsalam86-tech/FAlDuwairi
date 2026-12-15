# Financial rules

Every figure Daftar shows is computed from stored records with the functions in `src/lib/finance`.
Nothing is hard-coded and nothing is estimated silently. This page is the reference for those rules.

## Money representation

- All amounts are **integers in minor units** (`*_minor` columns, `number` in TypeScript).
  KWD, BHD and OMR have 3 decimals (1 KD = 1000 fils); SAR, AED and QAR have 2.
- User input is parsed from strings with `parseMoney` (accepts Arabic-Indic digits, rejects more decimals
  than the currency allows). Floats are never used for money; ESLint forbids `Math.round(x * 1000)`.
- Rounding (percentages, basis points) is half away from zero (`divRound`). Price suggestions round **up**
  to the next minor unit (`priceForMargin`, BigInt arithmetic) so the target margin is never missed.
- Quantities are whole numbers.

## Order amounts (`calculateOrderAmounts`)

| Field | Rule |
|---|---|
| Line subtotal | quantity × unit price |
| Subtotal | Σ line subtotals |
| Discount | 0 ≤ discount ≤ subtotal (otherwise `discount_exceeds_subtotal`) |
| Total | subtotal − discount + delivery charge + tax |
| COGS (product costs) | Σ quantity × unit cost + customisation cost |
| `cogs_complete` | false when any line has an unknown (null) cost |
| Direct costs | packaging + courier + payment processing fees |

Costs are snapshotted on the order when it is created, so later product cost changes do not rewrite history.
An unknown cost is stored as `NULL` and the order's profit is labelled **estimated**; it is never treated as zero.

The database repeats the identities as `CHECK` constraints (`total = subtotal − discount + delivery + tax`,
`net_sales = total − tax − allowance`, `gross = net_sales − cogs`, `contribution = gross − direct`).

## Payments (`summarizePayments`)

Payments are an append-only ledger (`app.payments`): `kind` is `payment` or `refund`; mistakes are **voided**
(with a reason), never edited or deleted. Only `succeeded` rows count.

- Paid = Σ succeeded payments; Refunded = Σ succeeded refunds.
- **Allowance** = refunds whose reason is `return` or `compensation`: they reduce what the customer owes and the
  sale itself. Refunds for `overpayment`, `cancellation` or `other` only move cash back.
- Net collected = paid − refunded.
- Amount due = total − allowance; **0** for cancelled or returned orders.
- Outstanding = amount due − net collected. Negative means the business owes the customer money back
  (the UI shows "owed to customer" and warns when cancelling or returning an order with money collected).
- Payment status, in order of precedence: unpaid (nothing paid) → overpaid (net collected > amount due) →
  refunded (refunds made and net collected ≤ 0) → paid / partially refunded (net collected = amount due) →
  partially refunded (any refund) → partially paid.
- A refund can never exceed what was collected on the order. Draft orders cannot take payments.
- Payment status is derived from transactions only; client-reported payment success is never trusted.

## Profit (`calculateOrderProfit`, `calculateOperatingProfit`)

- Net sales = total − tax − allowance.
- Gross profit = net sales − COGS.
- Contribution (profit after direct costs) = gross profit − direct costs.
- Operating profit for a period = Σ gross profit − Σ direct costs − operating expenses.
- **Recognition:** revenue and profit count when an order is **completed**, on its `completed_at` date in the
  business time zone. Returned and cancelled orders are excluded. Open orders do not count yet.
- Cash collected is separate: succeeded payments minus succeeded refunds by `paid_at`.

## Expenses

Expense categories have a `kind`:

- `operating` (rent, salaries, advertising, utilities, delivery, fees…): subtracted in operating profit.
- `stock` (inventory purchases, ingredients, packaging stock): **cash flow only**. Their cost reaches profit
  through product costs when goods are sold, so counting them again would double count.

## Inventory

- Stock moves only through `app.adjust_stock` (manual: initial, purchase, adjustment, damaged, return) and
  `app.order_stock` (orders). Every change writes an `inventory_movements` row.
- Orders deduct stock once (per item flag `stock_deducted`), on confirmation or on completion (business setting).
  Cancelling restores it; returning puts it back with reason `return`. Repeating a status never deducts twice.

## Comparisons and percentages

- `percentChange(current, previous)` returns `null` when the previous value is 0 (shown as "—", never "+100%").
- Margin = profit ÷ price; markup = profit ÷ cost. Both are shown with their definitions in the product calculator.

## Acceptance test

Automated in `tests/unit/finance.test.ts` (pure functions) and `tests/db/orders.test.ts` (through the services
and the database): 3 perfumes × 10.000 KD, cost 4.000 each, discount 2.000, delivery charge 2.000, courier 1.500,
packaging 1.000, processing fee 0.500, deposit 10.000 →
subtotal 30.000, total 30.000, outstanding 20.000, product costs 12.000, gross profit 18.000,
other direct costs 3.000, contribution 15.000.

## Not tax or accounting advice

Daftar is a business management tool, not certified accounting software. VAT is not applied in Kuwait at the
time of writing; the `tax_minor` field exists for GCC markets but no tax rules are implemented. Merchants
should confirm their obligations with a qualified accountant.
