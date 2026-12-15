import type { NextRequest } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { assertBusiness } from "@/server/context";
import { toAppError } from "@/server/errors";
import { listExpenses } from "@/server/services/expenses";
import { hasFeature } from "@/lib/entitlements";
import { PAYMENT_METHODS } from "@/lib/finance";
import { toDecimalString } from "@/lib/money";
import { csvResponse, toCsv } from "../../payments/_lib/csv";
import { resolveRange } from "../../payments/_lib/range";

export const dynamic = "force-dynamic";

const MAX_ROWS = 5000;

/** CSV of expenses with the same filters as the page (default period: this month). */
export async function GET(request: NextRequest) {
  let ctx;
  try {
    ctx = await assertBusiness("expenses.read");
  } catch (error) {
    const code = toAppError(error).code;
    return new Response(code, { status: code === "unauthenticated" ? 401 : 403 });
  }
  if (!hasFeature(ctx.entitlements, "expenses")) return new Response("plan_feature", { status: 403 });

  const sp = request.nextUrl.searchParams;
  const range = resolveRange(
    { period: sp.get("period") ?? undefined, from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined },
    ctx.business.timezone,
    "this_month",
  );
  const method = sp.get("method") ?? undefined;
  const result = await listExpenses(ctx, {
    q: sp.get("q") ?? undefined,
    category: sp.get("category") ?? undefined,
    method: method === "none" || (method && (PAYMENT_METHODS as readonly string[]).includes(method)) ? method : undefined,
    from: range.from,
    to: range.to,
    page: 1,
    pageSize: MAX_ROWS,
  });

  const t = await getTranslations("expenses");
  const ts = await getTranslations("statuses");
  const locale = await getLocale();
  const currency = ctx.business.currency;
  const csv = toCsv(
    [
      t("col.date"),
      t("col.category"),
      t("col.kind"),
      t("form.description"),
      t("col.supplier"),
      t("col.method"),
      t("col.amount"),
      t("col.order"),
      t("col.receipt"),
      t("col.notes"),
      t("col.recordedBy"),
    ],
    result.rows.map((e) => [
      e.spentOn,
      locale === "ar" ? e.categoryNameAr : e.categoryNameEn,
      t(`kind.${e.categoryKind}`),
      e.description,
      e.supplier,
      e.paymentMethod ? ts(`method.${e.paymentMethod}` as never) : "",
      toDecimalString(e.amountMinor, currency),
      e.orderNumber,
      e.hasReceipt ? t("hasReceipt") : "",
      e.notes,
      e.createdByName,
    ]),
  );
  return csvResponse(csv, `${t("csvFile")}-${range.from ?? "all"}${range.to ? `-${range.to}` : ""}.csv`);
}
