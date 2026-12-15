import type { Locator, Page } from "@playwright/test";
import { byId, expect, idFromUrl, UUID_PATH } from "./fixtures";
import { ar, fmt } from "./i18n";

export interface OrderLine {
  /** Pick a catalogue product by (part of) its name, or type a manual line with `name` and `unitPrice`. */
  product?: string;
  name?: string;
  quantity?: number;
  unitPrice?: string;
}

export interface NewOrder {
  customerName?: string;
  customerPhone?: string;
  lines: OrderLine[];
  discount?: string;
  deliveryFee?: string;
  packagingCost?: string;
  courierCost?: string;
  processingFee?: string;
  deposit?: string;
  fulfillment?: "delivery" | "pickup" | "none";
}

const f = ar.orders.form;

/** Fills /app/orders/new the way a seller does: customer, products from the picker, amounts, costs, deposit. */
export async function fillOrderForm(page: Page, order: NewOrder): Promise<void> {
  if (order.customerName) await byId(page, "customerName").fill(order.customerName);
  if (order.customerPhone) await byId(page, "customerPhone").fill(order.customerPhone);

  for (const [i, line] of order.lines.entries()) {
    if (line.product) {
      await page.getByRole("combobox", { name: f.searchProducts }).fill(line.product);
      await page.locator("#product-options").getByRole("option").filter({ hasText: line.product }).first().getByRole("button").click();
      await expect(byId(page, `items.${i}.name`)).toHaveValue(new RegExp(line.product));
    } else {
      if (i > 0) await page.getByRole("button", { name: f.addCustomItem }).click();
      await byId(page, `items.${i}.name`).fill(line.name ?? "");
      await byId(page, `items.${i}.unitPrice`).fill(line.unitPrice ?? "");
    }
    if (line.quantity && line.quantity !== 1) await byId(page, `items.${i}.quantity`).fill(String(line.quantity));
  }

  if (order.fulfillment) await page.getByRole("radiogroup", { name: f.fulfillment }).getByText(ar.statuses.fulfillment[order.fulfillment], { exact: true }).click();
  if (order.discount) await byId(page, "discount").fill(order.discount);
  if (order.deliveryFee) await byId(page, "deliveryFee").fill(order.deliveryFee);

  if (order.packagingCost || order.courierCost || order.processingFee) {
    const toggle = page.getByRole("button", { name: f.moreDetails });
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
    if (order.packagingCost) await byId(page, "packagingCost").fill(order.packagingCost);
    if (order.courierCost) await byId(page, "courierCost").fill(order.courierCost);
    if (order.processingFee) await byId(page, "processingFee").fill(order.processingFee);
  }

  if (order.deposit) await byId(page, "deposit.amount").fill(order.deposit);
}

export type SaveAs = "confirmed" | "pending" | "draft";

const SAVE_LABEL: Record<SaveAs, string> = { confirmed: f.saveConfirmed, pending: f.savePending, draft: f.saveDraft };

/** Clicks the visible save button (desktop aside or the mobile bottom bar). */
export function saveButton(page: Page, as: SaveAs = "confirmed"): Locator {
  return page.getByRole("button", { name: SAVE_LABEL[as], exact: true });
}

/** Saves the form and waits for the order page; returns the new order id and number. */
export async function saveOrder(page: Page, as: SaveAs = "confirmed"): Promise<{ id: string; number: string }> {
  await saveButton(page, as).click();
  await page.waitForURL(UUID_PATH("/app/orders"));
  const id = idFromUrl(page);
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toBeVisible();
  const number = ((await heading.textContent()) ?? "").match(/[A-Z0-9]+(?:-\d+)+/)?.[0] ?? "";
  await expect(page.getByText(fmt(f.created, { number }))).toBeVisible();
  return { id, number };
}

export async function createOrder(page: Page, order: NewOrder, as: SaveAs = "confirmed"): Promise<{ id: string; number: string }> {
  await page.goto("/app/orders/new");
  await fillOrderForm(page, order);
  return saveOrder(page, as);
}

/**
 * The amount shown next to a label in the order page totals/profit cards (rows are "<label> … <amount>").
 * Matches the label exactly so "الربح" does not match "إجمالي الربح".
 */
export function amountRow(page: Page, label: string): Locator {
  return page
    .locator("div")
    .filter({ has: page.locator(":scope > span", { hasText: new RegExp(`^${label}$`) }) })
    .locator(":scope > span.num");
}

/** Moves the order to `to` with the status buttons on the order page. */
export async function changeStatus(page: Page, to: keyof typeof ar.orders.detail.next): Promise<void> {
  await page.getByRole("button", { name: ar.orders.detail.next[to], exact: true }).click();
  await expect(page.getByText(fmt(ar.orders.detail.statusChanged, { status: ar.statuses.order[to] }))).toBeVisible();
}

/** Opens the "more" menu on the order page and confirms cancel or return. */
export async function cancelOrReturn(page: Page, action: "cancel" | "return", reason?: string): Promise<void> {
  const d = ar.orders.detail;
  await page.getByRole("button", { name: ar.common.more, exact: true }).click();
  await page.getByRole("menuitem", { name: action === "cancel" ? d.cancelOrder : d.markReturned }).click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(dialog.getByRole("heading", { name: action === "cancel" ? d.cancelTitle : d.returnTitle })).toBeVisible();
  if (reason) await dialog.locator("#status-reason").fill(reason);
  await dialog.getByRole("button", { name: action === "cancel" ? d.cancelOrder : d.markReturned, exact: true }).click();
  const to = action === "cancel" ? "cancelled" : "returned";
  await expect(page.getByText(fmt(d.statusChanged, { status: ar.statuses.order[to] }))).toBeVisible();
}

/** Records a payment or refund with the order page payment panel. */
export async function recordPayment(
  page: Page,
  opts: { kind?: "payment" | "refund"; amount?: string; method?: string; refundReason?: string; reference?: string } = {},
): Promise<void> {
  const p = ar.orders.payments;
  const refund = opts.kind === "refund";
  await page.getByRole("button", { name: refund ? p.recordRefund : p.record, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: refund ? p.recordRefund : p.record });
  await expect(dialog).toBeVisible();
  if (opts.amount) await dialog.locator("#pay-amount").fill(opts.amount);
  if (opts.method) await dialog.locator("#pay-method").selectOption(opts.method);
  if (opts.refundReason) await dialog.locator("#pay-reason").selectOption(opts.refundReason);
  if (opts.reference) await dialog.locator("#pay-ref").fill(opts.reference);
  await dialog.getByRole("button", { name: ar.common.save, exact: true }).click();
  await expect(page.getByText(refund ? p.refundRecorded : p.paymentRecorded)).toBeVisible();
  await expect(dialog).toBeHidden();
}
