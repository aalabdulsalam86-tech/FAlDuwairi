import "server-only";
import { randomUUID } from "node:crypto";
import type { Tx } from "@/server/db";
import { isUuid, withSystem } from "@/server/db";
import { AppError } from "@/server/errors";
import { assertFeature, can, tenantTx, type BusinessContext } from "@/server/context";
import { env } from "@/server/env";
import { supabaseAdmin } from "@/server/supabase";
import { audit, likePattern, pageParams, toPage, type Page } from "./common";
import { fieldErrors } from "@/lib/validation/common";
import {
  dueRuns,
  expenseCategoryInputSchema,
  expenseInputSchema,
  receiptUploadRequestSchema,
  recurringExpenseInputSchema,
  RECEIPT_MAX_BYTES,
  RECEIPT_TYPES,
  sniffReceiptType,
  type ExpenseFrequency,
  type ExpenseKind,
} from "@/lib/validation/expense";
import { hasFeature, resolveEntitlements, type SubscriptionStatus } from "@/lib/entitlements";
import { todayInZone } from "@/lib/finance/period";

/**
 * Business expenses. Operating categories count against profit; stock categories (inventory, ingredients,
 * packaging stock) are cash flow only, because their cost reaches profit through product costs when goods sell.
 * Expenses are soft-deleted (deleted_at) so reports and audit keep their history.
 */

function assertRead(ctx: BusinessContext) {
  if (!can(ctx, "expenses.read")) throw new AppError("forbidden");
}

function assertWrite(ctx: BusinessContext) {
  if (!can(ctx, "expenses.write")) throw new AppError("forbidden");
  assertFeature(ctx, "expenses");
}

function validation(entity: string, errors: Record<string, string>): AppError {
  return new AppError("validation", entity, { fieldErrors: errors });
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export interface ExpenseCategory {
  id: string;
  key: string | null;
  nameAr: string;
  nameEn: string;
  kind: ExpenseKind;
  isArchived: boolean;
  sort: number;
}

export async function listExpenseCategories(ctx: BusinessContext, opts: { includeArchived?: boolean } = {}): Promise<ExpenseCategory[]> {
  assertRead(ctx);
  return tenantTx(ctx, (tx) => tx<ExpenseCategory[]>`
    select id, key, name_ar, name_en, kind, is_archived, sort from app.expense_categories
    where business_id = ${ctx.business.id} ${opts.includeArchived ? tx`` : tx`and not is_archived`}
    order by is_archived, sort, name_ar`);
}

export async function createExpenseCategory(ctx: BusinessContext, raw: unknown): Promise<ExpenseCategory> {
  assertWrite(ctx);
  const parsed = expenseCategoryInputSchema.safeParse(raw);
  if (!parsed.success) throw validation("category", fieldErrors(parsed.error));
  const input = parsed.data;
  return tenantTx(ctx, async (tx) => {
    const [dup] = await tx<{ id: string }[]>`
      select id from app.expense_categories
      where business_id = ${ctx.business.id} and not is_archived
        and (lower(name_ar) = lower(${input.nameAr}) or lower(name_en) = lower(${input.nameEn}))`;
    if (dup) throw validation("category", { nameAr: "conflict" });
    const [row] = await tx<ExpenseCategory[]>`
      insert into app.expense_categories (business_id, name_ar, name_en, kind, sort)
      values (${ctx.business.id}, ${input.nameAr}, ${input.nameEn}, ${input.kind},
              (select coalesce(max(sort), 0) + 1 from app.expense_categories where business_id = ${ctx.business.id}))
      returning id, key, name_ar, name_en, kind, is_archived, sort`;
    if (!row) throw new AppError("unknown");
    await audit(tx, ctx, "expense_category.created", "expense_category", row.id, { nameAr: input.nameAr, kind: input.kind });
    return row;
  });
}

/** Custom categories can be archived (hidden from new expenses); system categories cannot. */
export async function setExpenseCategoryArchived(ctx: BusinessContext, categoryId: string, archived: boolean): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(categoryId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const [c] = await tx<{ key: string | null }[]>`
      select key from app.expense_categories where id = ${categoryId} and business_id = ${ctx.business.id} for update`;
    if (!c) throw new AppError("not_found");
    if (c.key !== null) throw new AppError("invalid_state", "system category");
    await tx`update app.expense_categories set is_archived = ${archived} where id = ${categoryId}`;
    await audit(tx, ctx, archived ? "expense_category.archived" : "expense_category.restored", "expense_category", categoryId);
  });
}

async function assertCategory(tx: Tx, ctx: BusinessContext, categoryId: string, currentId?: string | null) {
  const [c] = await tx<{ isArchived: boolean }[]>`
    select is_archived from app.expense_categories where id = ${categoryId} and business_id = ${ctx.business.id}`;
  // An archived category stays valid on records that already use it, but is not offered for new ones.
  if (!c || (c.isArchived && categoryId !== currentId)) throw validation("expense", { categoryId: "requiredField" });
}

async function assertOrder(tx: Tx, ctx: BusinessContext, orderId: string) {
  const [o] = await tx<{ id: string }[]>`
    select id from app.orders where id = ${orderId} and business_id = ${ctx.business.id} and deleted_at is null`;
  if (!o) throw validation("expense", { orderId: "not_found" });
}

// ---------------------------------------------------------------------------
// Receipts (private bucket, signed URLs only)
// ---------------------------------------------------------------------------

/** Receipt upload needs the service-role key (signed upload and download URLs). Hidden when not configured. */
export function receiptsEnabled(): boolean {
  return Boolean(env().SUPABASE_SERVICE_ROLE_KEY);
}

function bucket() {
  return supabaseAdmin().storage.from(env().STORAGE_BUCKET);
}

function receiptPathPattern(businessId: string): RegExp {
  const ext = Object.values(RECEIPT_TYPES).join("|");
  return new RegExp(`^${businessId}/receipts/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(${ext})$`);
}

/**
 * Step 1 of a receipt upload: a one-time signed URL for a fresh path in this business's folder.
 * The browser PUTs the file straight to Storage (no 10 MB body through our server), then the expense
 * is saved with the path and verifyReceipt() checks what actually arrived.
 */
export async function prepareReceiptUpload(ctx: BusinessContext, raw: unknown): Promise<{ path: string; signedUrl: string }> {
  assertWrite(ctx);
  if (!receiptsEnabled()) throw new AppError("invalid_state", "storage not configured");
  const parsed = receiptUploadRequestSchema.safeParse(raw);
  if (!parsed.success) throw validation("receipt", { receiptPath: "validation" });
  const ext = RECEIPT_TYPES[parsed.data.type as keyof typeof RECEIPT_TYPES];
  const path = `${ctx.business.id}/receipts/${randomUUID()}.${ext}`;
  const { data, error } = await bucket().createSignedUploadUrl(path);
  if (error || !data) throw new AppError("unknown", error?.message ?? "signed upload url");
  return { path, signedUrl: data.signedUrl };
}

/** Checks an uploaded receipt: our folder, at most 10 MB, and the bytes match the extension. Removes bad files. */
async function verifyReceipt(ctx: BusinessContext, path: string): Promise<string> {
  if (!receiptsEnabled() || !receiptPathPattern(ctx.business.id).test(path)) throw validation("expense", { receiptPath: "validation" });
  const { data, error } = await bucket().download(path);
  if (error || !data) throw validation("expense", { receiptPath: "validation" });
  const head = new Uint8Array(await data.slice(0, 32).arrayBuffer());
  const sniffed = sniffReceiptType(head);
  const ext = path.slice(path.lastIndexOf(".") + 1);
  if (data.size > RECEIPT_MAX_BYTES || !sniffed || RECEIPT_TYPES[sniffed] !== ext) {
    await bucket().remove([path]).catch(() => undefined);
    throw validation("expense", { receiptPath: "validation" });
  }
  return path;
}

async function removeReceipt(path: string | null): Promise<void> {
  if (!path || !receiptsEnabled()) return;
  await bucket()
    .remove([path])
    .catch(() => undefined);
}

/** Short-lived signed URL for an expense's receipt, after the permission check. */
export async function receiptUrl(ctx: BusinessContext, expenseId: string): Promise<string | null> {
  assertRead(ctx);
  if (!isUuid(expenseId) || !receiptsEnabled()) return null;
  const path = await tenantTx(ctx, async (tx) => {
    const [row] = await tx<{ receiptPath: string | null }[]>`
      select receipt_path from app.expenses where id = ${expenseId} and business_id = ${ctx.business.id} and deleted_at is null`;
    return row?.receiptPath ?? null;
  });
  if (!path) return null;
  const { data, error } = await bucket().createSignedUrl(path, 120);
  if (error || !data) return null;
  return data.signedUrl;
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

export interface ExpenseRow {
  id: string;
  spentOn: string;
  amountMinor: number;
  categoryId: string;
  categoryNameAr: string;
  categoryNameEn: string;
  categoryKind: ExpenseKind;
  description: string | null;
  supplier: string | null;
  paymentMethod: string | null;
  orderId: string | null;
  orderNumber: string | null;
  hasReceipt: boolean;
  recurringExpenseId: string | null;
  notes: string | null;
  createdByName: string | null;
}

export interface ExpenseCategoryTotal {
  categoryId: string;
  nameAr: string;
  nameEn: string;
  kind: ExpenseKind;
  totalMinor: number;
  count: number;
}

export interface ExpenseTotals {
  totalMinor: number;
  operatingMinor: number;
  stockMinor: number;
  byCategory: ExpenseCategoryTotal[];
}

export interface ExpenseFilters {
  q?: string;
  category?: string;
  method?: string;
  from?: string;
  to?: string;
  page?: string | number;
  pageSize?: number;
}

export async function listExpenses(ctx: BusinessContext, f: ExpenseFilters): Promise<Page<ExpenseRow> & { totals: ExpenseTotals }> {
  assertRead(ctx);
  const { page, limit, offset } = pageParams(f.page, Math.min(Math.max(f.pageSize ?? 30, 1), 5000));
  return tenantTx(ctx, async (tx) => {
    const q = f.q?.trim();
    const conds = [
      tx`e.business_id = ${ctx.business.id}`,
      tx`e.deleted_at is null`,
      ...(q
        ? [tx`(e.description ilike ${likePattern(q)} or e.supplier ilike ${likePattern(q)} or e.notes ilike ${likePattern(q)}
               or exists (select 1 from app.orders so where so.id = e.order_id and so.order_number ilike ${likePattern(q)}))`]
        : []),
      ...(f.category && isUuid(f.category) ? [tx`e.category_id = ${f.category}`] : []),
      ...(f.method && f.method !== "all" ? [f.method === "none" ? tx`e.payment_method is null` : tx`e.payment_method = ${f.method}`] : []),
      ...(f.from ? [tx`e.spent_on >= ${f.from}`] : []),
      ...(f.to ? [tx`e.spent_on <= ${f.to}`] : []),
    ];
    const where = conds.reduce((acc, c, i) => (i === 0 ? tx`${c}` : tx`${acc} and ${c}`));
    const byCategory = await tx<ExpenseCategoryTotal[]>`
      select c.id as category_id, c.name_ar, c.name_en, c.kind, sum(e.amount_minor)::bigint as total_minor, count(*)::int as count
      from app.expenses e join app.expense_categories c on c.id = e.category_id
      where ${where}
      group by c.id, c.name_ar, c.name_en, c.kind
      order by total_minor desc`;
    const rows = await tx<ExpenseRow[]>`
      select e.id, e.spent_on, e.amount_minor, e.category_id, c.name_ar as category_name_ar, c.name_en as category_name_en,
             c.kind as category_kind, e.description, e.supplier, e.payment_method, e.order_id, o.order_number,
             (e.receipt_path is not null) as has_receipt, e.recurring_expense_id, e.notes, pr.full_name as created_by_name
      from app.expenses e
      join app.expense_categories c on c.id = e.category_id
      left join app.orders o on o.id = e.order_id
      left join app.profiles pr on pr.id = e.created_by
      where ${where}
      order by e.spent_on desc, e.created_at desc
      limit ${limit} offset ${offset}`;
    const count = byCategory.reduce((n, c) => n + c.count, 0);
    const sum = (kind?: ExpenseKind) => byCategory.filter((c) => !kind || c.kind === kind).reduce((n, c) => n + c.totalMinor, 0);
    return {
      ...toPage(rows, count, page, limit),
      totals: { totalMinor: sum(), operatingMinor: sum("operating"), stockMinor: sum("stock"), byCategory },
    };
  });
}

function parseExpense(ctx: BusinessContext, raw: unknown) {
  const parsed = expenseInputSchema(ctx.business.currency).safeParse(raw);
  if (!parsed.success) throw validation("expense", fieldErrors(parsed.error));
  return parsed.data;
}

export async function createExpense(ctx: BusinessContext, raw: unknown): Promise<{ id: string; duplicate: boolean }> {
  assertWrite(ctx);
  const input = parseExpense(ctx, raw);
  if (input.clientRequestId) {
    const dup = await tenantTx(ctx, (tx) => tx<{ id: string }[]>`
      select id from app.expenses where business_id = ${ctx.business.id} and client_request_id = ${input.clientRequestId}`);
    if (dup[0]) return { id: dup[0].id, duplicate: true };
  }
  // Storage checks happen before the transaction so no connection is held during the download.
  const receiptPath = input.receiptPath ? await verifyReceipt(ctx, input.receiptPath) : null;
  return tenantTx(ctx, async (tx) => {
    await assertCategory(tx, ctx, input.categoryId);
    if (input.orderId) await assertOrder(tx, ctx, input.orderId);
    const [row] = await tx<{ id: string }[]>`
      insert into app.expenses (business_id, category_id, amount_minor, spent_on, description, supplier, payment_method,
                                receipt_path, order_id, notes, client_request_id, created_by)
      values (${ctx.business.id}, ${input.categoryId}, ${input.amount}, ${input.spentOn}, ${input.description}, ${input.supplier},
              ${input.paymentMethod}, ${receiptPath}, ${input.orderId}, ${input.notes}, ${input.clientRequestId}, ${ctx.userId})
      on conflict (business_id, client_request_id) where client_request_id is not null do nothing
      returning id`;
    if (!row) {
      const [dup] = await tx<{ id: string }[]>`
        select id from app.expenses where business_id = ${ctx.business.id} and client_request_id = ${input.clientRequestId}`;
      if (!dup) throw new AppError("unknown");
      return { id: dup.id, duplicate: true };
    }
    await audit(tx, ctx, "expense.created", "expense", row.id, { amountMinor: input.amount, categoryId: input.categoryId });
    return { id: row.id, duplicate: false };
  });
}

export async function updateExpense(ctx: BusinessContext, expenseId: string, raw: unknown): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(expenseId)) throw new AppError("not_found");
  const input = parseExpense(ctx, raw);
  const current = await tenantTx(ctx, async (tx) => {
    const [row] = await tx<{ receiptPath: string | null }[]>`
      select receipt_path from app.expenses where id = ${expenseId} and business_id = ${ctx.business.id} and deleted_at is null`;
    return row;
  });
  if (!current) throw new AppError("not_found");
  // Omitted = keep the current receipt (the browser never sees storage paths of saved receipts).
  const wanted = input.receiptPath === undefined ? current.receiptPath : input.receiptPath;
  const receiptChanged = wanted !== current.receiptPath;
  const receiptPath = receiptChanged && wanted ? await verifyReceipt(ctx, wanted) : wanted;
  await tenantTx(ctx, async (tx) => {
    const [old] = await tx<{ categoryId: string; amountMinor: number }[]>`
      select category_id, amount_minor from app.expenses
      where id = ${expenseId} and business_id = ${ctx.business.id} and deleted_at is null for update`;
    if (!old) throw new AppError("not_found");
    await assertCategory(tx, ctx, input.categoryId, old.categoryId);
    if (input.orderId) await assertOrder(tx, ctx, input.orderId);
    await tx`update app.expenses set
        category_id = ${input.categoryId}, amount_minor = ${input.amount}, spent_on = ${input.spentOn},
        description = ${input.description}, supplier = ${input.supplier}, payment_method = ${input.paymentMethod},
        receipt_path = ${receiptPath}, order_id = ${input.orderId}, notes = ${input.notes}
      where id = ${expenseId}`;
    await audit(tx, ctx, "expense.updated", "expense", expenseId, {
      amountMinor: input.amount,
      previousAmountMinor: old.amountMinor,
      categoryId: input.categoryId,
    });
  });
  if (receiptChanged) await removeReceipt(current.receiptPath);
}

/** Soft delete: the row stays for the audit trail and disappears from lists and reports. */
export async function deleteExpense(ctx: BusinessContext, expenseId: string): Promise<void> {
  assertWrite(ctx);
  if (!isUuid(expenseId)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.expenses set deleted_at = now()
      where id = ${expenseId} and business_id = ${ctx.business.id} and deleted_at is null returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, "expense.deleted", "expense", expenseId);
  });
}

// ---------------------------------------------------------------------------
// Recurring expenses
// ---------------------------------------------------------------------------

export interface RecurringExpenseRow {
  id: string;
  categoryId: string;
  categoryNameAr: string;
  categoryNameEn: string;
  categoryKind: ExpenseKind;
  amountMinor: number;
  description: string;
  supplier: string | null;
  paymentMethod: string | null;
  frequency: ExpenseFrequency;
  nextRunOn: string;
  isActive: boolean;
  lastRunOn: string | null;
}

function assertRecurringWrite(ctx: BusinessContext) {
  assertWrite(ctx);
  assertFeature(ctx, "recurring_expenses");
}

export async function listRecurringExpenses(ctx: BusinessContext): Promise<RecurringExpenseRow[]> {
  assertRead(ctx);
  return tenantTx(ctx, (tx) => tx<RecurringExpenseRow[]>`
    select r.id, r.category_id, c.name_ar as category_name_ar, c.name_en as category_name_en, c.kind as category_kind,
           r.amount_minor, r.description, r.supplier, r.payment_method, r.frequency, r.next_run_on, r.is_active,
           (select max(e.recurring_run_on) from app.expenses e where e.recurring_expense_id = r.id and e.deleted_at is null) as last_run_on
    from app.recurring_expenses r join app.expense_categories c on c.id = r.category_id
    where r.business_id = ${ctx.business.id}
    order by r.is_active desc, r.next_run_on, r.description`);
}

function parseRecurring(ctx: BusinessContext, raw: unknown) {
  const parsed = recurringExpenseInputSchema(ctx.business.currency).safeParse(raw);
  if (!parsed.success) throw validation("recurring_expense", fieldErrors(parsed.error));
  return parsed.data;
}

export async function createRecurringExpense(ctx: BusinessContext, raw: unknown): Promise<{ id: string }> {
  assertRecurringWrite(ctx);
  const input = parseRecurring(ctx, raw);
  return tenantTx(ctx, async (tx) => {
    await assertCategory(tx, ctx, input.categoryId);
    const [row] = await tx<{ id: string }[]>`
      insert into app.recurring_expenses (business_id, category_id, amount_minor, description, supplier, payment_method,
                                          frequency, next_run_on, anchor_on, is_active, created_by)
      values (${ctx.business.id}, ${input.categoryId}, ${input.amount}, ${input.description}, ${input.supplier}, ${input.paymentMethod},
              ${input.frequency}, ${input.nextRunOn}, ${input.nextRunOn}, ${input.isActive}, ${ctx.userId})
      returning id`;
    if (!row) throw new AppError("unknown");
    await audit(tx, ctx, "recurring_expense.created", "recurring_expense", row.id, { amountMinor: input.amount, frequency: input.frequency });
    return row;
  });
}

export async function updateRecurringExpense(ctx: BusinessContext, id: string, raw: unknown): Promise<void> {
  assertRecurringWrite(ctx);
  if (!isUuid(id)) throw new AppError("not_found");
  const input = parseRecurring(ctx, raw);
  await tenantTx(ctx, async (tx) => {
    const [old] = await tx<{ categoryId: string; nextRunOn: string }[]>`
      select category_id, next_run_on from app.recurring_expenses where id = ${id} and business_id = ${ctx.business.id} for update`;
    if (!old) throw new AppError("not_found");
    await assertCategory(tx, ctx, input.categoryId, old.categoryId);
    // Moving the next date also moves the day the schedule follows (e.g. rent now due on the 5th).
    const moved = input.nextRunOn !== old.nextRunOn;
    await tx`update app.recurring_expenses set
        category_id = ${input.categoryId}, amount_minor = ${input.amount}, description = ${input.description},
        supplier = ${input.supplier}, payment_method = ${input.paymentMethod}, frequency = ${input.frequency},
        next_run_on = ${input.nextRunOn}, is_active = ${input.isActive}
        ${moved ? tx`, anchor_on = ${input.nextRunOn}` : tx``}
      where id = ${id}`;
    await audit(tx, ctx, "recurring_expense.updated", "recurring_expense", id, { amountMinor: input.amount, frequency: input.frequency });
  });
}

export async function setRecurringExpenseActive(ctx: BusinessContext, id: string, active: boolean): Promise<void> {
  // Pausing is always allowed (also after a downgrade); resuming needs the plan feature.
  if (active) assertRecurringWrite(ctx);
  else if (!can(ctx, "expenses.write")) throw new AppError("forbidden");
  if (!isUuid(id)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`update app.recurring_expenses set is_active = ${active}
      where id = ${id} and business_id = ${ctx.business.id} returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, active ? "recurring_expense.resumed" : "recurring_expense.paused", "recurring_expense", id);
  });
}

/** Deletes the schedule only; expenses it already created stay (their link is cleared). */
export async function deleteRecurringExpense(ctx: BusinessContext, id: string): Promise<void> {
  if (!can(ctx, "expenses.write")) throw new AppError("forbidden");
  if (!isUuid(id)) throw new AppError("not_found");
  await tenantTx(ctx, async (tx) => {
    const rows = await tx`delete from app.recurring_expenses where id = ${id} and business_id = ${ctx.business.id} returning id`;
    if (rows.length === 0) throw new AppError("not_found");
    await audit(tx, ctx, "recurring_expense.deleted", "recurring_expense", id);
  });
}

// ---------------------------------------------------------------------------
// Cron: create due recurring expenses (system context, no user)
// ---------------------------------------------------------------------------

export interface RecurringRunResult {
  schedules: number;
  created: number;
  skippedRuns: number;
  notEntitled: number;
  failed: number;
}

interface DueSchedule {
  id: string;
  timezone: string;
  isDemo: boolean;
  planId: string | null;
  status: string | null;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  graceUntil: Date | null;
  limits: Record<string, number | null> | null;
  features: string[] | null;
}

/**
 * Creates every due run of active recurring expenses, idempotently: one expense per (schedule, run date),
 * enforced by a unique index, so overlapping or repeated cron calls cannot double-book. Each schedule runs in
 * its own transaction with its row locked; at most MAX_CATCH_UP_RUNS missed runs are created per schedule.
 * Businesses whose plan no longer includes recurring expenses are left untouched until they upgrade.
 */
export async function runDueRecurringExpenses(now: Date = new Date(), batch = 500): Promise<RecurringRunResult> {
  const result: RecurringRunResult = { schedules: 0, created: 0, skippedRuns: 0, notEntitled: 0, failed: 0 };
  const due = await withSystem((tx) => tx<DueSchedule[]>`
    select r.id, b.timezone, b.is_demo, s.plan_id, s.status, s.trial_ends_at, s.current_period_end, s.grace_until,
           p.limits, p.features
    from app.recurring_expenses r
    join app.businesses b on b.id = r.business_id and b.deleted_at is null and b.status = 'active'
    left join app.subscriptions s on s.owner_id = b.owner_id and s.status in ('trialing', 'active', 'past_due')
    left join app.plans p on p.id = s.plan_id
    where r.is_active and r.next_run_on <= (${now.toISOString()}::timestamptz at time zone b.timezone)::date
    order by r.next_run_on
    limit ${batch}`);

  for (const s of due) {
    const entitlements = resolveEntitlements(
      {
        planId: s.planId,
        status: s.status as SubscriptionStatus | null,
        trialEndsAt: s.trialEndsAt,
        currentPeriodEnd: s.currentPeriodEnd,
        graceUntil: s.graceUntil,
        limits: s.limits,
        features: s.features,
        isDemo: s.isDemo,
      },
      now,
    );
    if (!hasFeature(entitlements, "recurring_expenses")) {
      result.notEntitled++;
      continue;
    }
    const today = todayInZone(s.timezone, now);
    try {
      const outcome = await withSystem(async (tx) => {
        const [r] = await tx<
          {
            id: string;
            businessId: string;
            categoryId: string;
            amountMinor: number;
            description: string;
            supplier: string | null;
            paymentMethod: string | null;
            frequency: ExpenseFrequency;
            nextRunOn: string;
            anchorOn: string | null;
            createdBy: string | null;
          }[]
        >`select id, business_id, category_id, amount_minor, description, supplier, payment_method, frequency, next_run_on,
                 anchor_on, created_by
          from app.recurring_expenses where id = ${s.id} and is_active and next_run_on <= ${today}
          for update skip locked`;
        if (!r) return null;
        const plan = dueRuns(r.nextRunOn, r.frequency, r.anchorOn, today);
        let created = 0;
        for (const runOn of plan.runs) {
          const inserted = await tx`
            insert into app.expenses (business_id, category_id, amount_minor, spent_on, description, supplier, payment_method,
                                      recurring_expense_id, recurring_run_on, created_by)
            values (${r.businessId}, ${r.categoryId}, ${r.amountMinor}, ${runOn}, ${r.description}, ${r.supplier},
                    ${r.paymentMethod}, ${r.id}, ${runOn}, ${r.createdBy})
            on conflict (recurring_expense_id, recurring_run_on) where recurring_expense_id is not null do nothing
            returning id`;
          created += inserted.length;
        }
        await tx`update app.recurring_expenses set next_run_on = ${plan.nextRunOn} where id = ${r.id}`;
        await tx`insert into app.audit_logs (business_id, actor_id, action, entity_type, entity_id, data)
          values (${r.businessId}, null, 'recurring_expense.ran', 'recurring_expense', ${r.id},
                  ${tx.json({ runs: plan.runs, created, skipped: plan.skipped, nextRunOn: plan.nextRunOn })})`;
        return { created, skipped: plan.skipped };
      });
      if (outcome) {
        result.schedules++;
        result.created += outcome.created;
        result.skippedRuns += outcome.skipped;
      }
    } catch (error) {
      result.failed++;
      console.error("[daftar] recurring expense run failed", s.id, error);
    }
  }
  return result;
}
