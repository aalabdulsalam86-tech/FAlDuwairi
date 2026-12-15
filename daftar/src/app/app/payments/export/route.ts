import type { NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { assertBusiness } from "@/server/context";
import { toAppError } from "@/server/errors";
import { listPayments, type PaymentListRow } from "@/server/services/payments";
import { hasFeature } from "@/lib/entitlements";
import { PAYMENT_METHODS } from "@/lib/finance";
import { toDecimalString } from "@/lib/money";
import { csvResponse, toCsv } from "../_lib/csv";
import { resolveRange } from "../_lib/range";

export const dynamic = "force-dynamic";

/** Up to 20 pages of 5,000 rows (100,000 payments) per export. */
const PAGE_SIZE = 5000;
const MAX_PAGES = 20;

/** CSV of the payments ledger with the same filters as the page. */
export async function GET(request: NextRequest) {
  let ctx;
  try {
    ctx = await assertBusiness("payments.read");
  } catch (error) {
    const code = toAppError(error).code;
    return new Response(code, { status: code === "unauthenticated" ? 401 : 403 });
  }
  if (!hasFeature(ctx.entitlements, "payments")) return new Response("plan_feature", { status: 403 });

  const sp = request.nextUrl.searchParams;
  const range = resolveRange(
    { period: sp.get("period") ?? undefined, from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined },
    ctx.business.timezone,
    "all",
  );
  const method = sp.get("method") ?? undefined;
  const filters = {
    q: sp.get("q") ?? undefined,
    method: method && (PAYMENT_METHODS as readonly string[]).includes(method) ? method : undefined,
    kind: sp.get("kind") ?? undefined,
    from: range.from,
    to: range.to,
  };

  const rows: PaymentListRow[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const result = await listPayments(ctx, { ...filters, page, pageSize: PAGE_SIZE });
    rows.push(...result.rows);
    if (page >= result.pages) break;
  }

  const t = await getTranslations("payments.ledger");
  const ts = await getTranslations("statuses");
  const tz = ctx.business.timezone;
  const currency = ctx.business.currency;
  const dateTime = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const csv = toCsv(
    [t("colDate"), t("colOrder"), t("colCustomer"), t("colKind"), t("colMethod"), t("colAmount"), t("colStatus"), t("colReference"), t("colRecordedBy")],
    rows.map((p) => [
      dateTime.format(new Date(p.paidAt)).replace(",", ""),
      p.orderNumber,
      p.customerName,
      p.kind === "refund" ? t("refund") : t("payment"),
      ts(`method.${p.method}` as never),
      toDecimalString(p.kind === "refund" ? -p.amountMinor : p.amountMinor, currency),
      p.status === "voided" ? t("voided") : t("succeeded"),
      p.reference,
      p.recordedByName,
    ]),
  );
  return csvResponse(csv, `${t("csvFile")}-${range.from ?? "all"}${range.to ? `-${range.to}` : ""}.csv`);
}
