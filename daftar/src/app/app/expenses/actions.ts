"use server";

import { revalidatePath } from "next/cache";
import { assertBusiness } from "@/server/context";
import { runAction } from "@/server/actions";
import {
  createExpense,
  createExpenseCategory,
  createRecurringExpense,
  deleteExpense,
  deleteRecurringExpense,
  prepareReceiptUpload,
  setExpenseCategoryArchived,
  setRecurringExpenseActive,
  updateExpense,
  updateRecurringExpense,
} from "@/server/services/expenses";
import { listOrders } from "@/server/services/orders";

function refresh() {
  // Expenses feed the dashboard and reports too.
  revalidatePath("/app", "layout");
}

export async function createExpenseAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    const result = await createExpense(ctx, raw);
    refresh();
    return result;
  });
}

export async function updateExpenseAction(expenseId: string, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    await updateExpense(ctx, expenseId, raw);
    refresh();
    return null;
  });
}

export async function deleteExpenseAction(expenseId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    await deleteExpense(ctx, expenseId);
    refresh();
    return null;
  });
}

export async function createCategoryAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    const category = await createExpenseCategory(ctx, raw);
    revalidatePath("/app/expenses");
    return category;
  });
}

export async function setCategoryArchivedAction(categoryId: string, archived: boolean) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    await setExpenseCategoryArchived(ctx, categoryId, Boolean(archived));
    revalidatePath("/app/expenses");
    return null;
  });
}

/** Step 1 of a receipt upload: returns a one-time signed URL the browser PUTs the file to. */
export async function prepareReceiptUploadAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    return prepareReceiptUpload(ctx, raw);
  });
}

/** Orders to link an expense to (only orders this user can see, through RLS). */
export async function searchOrdersForExpenseAction(query: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    const page = await listOrders(ctx, { q: String(query ?? "").slice(0, 80), pageSize: 8 });
    return page.rows.map((r) => ({ id: r.id, orderNumber: r.orderNumber, customerName: r.customerName, orderDate: r.orderDate }));
  });
}

export async function createRecurringAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    const result = await createRecurringExpense(ctx, raw);
    revalidatePath("/app/expenses");
    return result;
  });
}

export async function updateRecurringAction(id: string, raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    await updateRecurringExpense(ctx, id, raw);
    revalidatePath("/app/expenses");
    return null;
  });
}

export async function setRecurringActiveAction(id: string, active: boolean) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    await setRecurringExpenseActive(ctx, id, Boolean(active));
    revalidatePath("/app/expenses");
    return null;
  });
}

export async function deleteRecurringAction(id: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("expenses.write");
    await deleteRecurringExpense(ctx, id);
    revalidatePath("/app/expenses");
    return null;
  });
}
