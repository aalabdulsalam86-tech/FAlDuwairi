import type { NextRequest } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { assertBusiness } from "@/server/context";
import { toAppError } from "@/server/errors";
import { exportCustomers } from "@/server/services/customers";
import { businessToday } from "@/server/services/common";
import { toDecimalString } from "@/lib/money";
import { areaLabel } from "@/lib/kuwait/areas";
import { toCsv } from "@/lib/validation/customer";

/** CSV of the customer list with the same filters as the page (needs data.export). */
export async function GET(request: NextRequest) {
  try {
    const ctx = await assertBusiness("data.export");
    const sp = request.nextUrl.searchParams;
    const filters = {
      q: sp.get("q") ?? undefined,
      segment: sp.get("segment") ?? undefined,
      tag: sp.get("tag") ?? undefined,
      sort: sp.get("sort") ?? undefined,
    };
    const { rows, money } = await exportCustomers(ctx, filters);
    const t = await getTranslations("customers.export.headers");
    const locale = await getLocale();
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.business.timezone });
    const currency = ctx.business.currency;
    const header = [
      t("name"),
      t("phone"),
      t("whatsapp"),
      t("instagram"),
      t("email"),
      t("area"),
      t("orders"),
      ...(money ? [t("spent"), t("outstanding")] : []),
      t("firstOrder"),
      t("lastOrder"),
      t("tags"),
      t("notes"),
      t("createdAt"),
    ];
    const body = rows.map((r) => [
      r.name,
      r.phone,
      r.whatsapp,
      r.instagram,
      r.email,
      r.area ? areaLabel(r.area, locale) : null,
      r.orderCount,
      ...(money ? [toDecimalString(r.totalSpentMinor ?? 0, currency), toDecimalString(r.outstandingMinor ?? 0, currency)] : []),
      r.firstOrderDate,
      r.lastOrderDate,
      r.tags.map((tag) => tag.name).join(" | "),
      r.notes,
      day.format(r.createdAt),
    ]);
    const filename = `customers-${businessToday(ctx)}.csv`;
    return new Response(toCsv([header, ...body]), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const code = toAppError(error).code;
    const status = code === "unauthenticated" ? 401 : code === "forbidden" || code === "read_only" || code === "plan_feature" ? 403 : 500;
    if (status === 500) console.error("[daftar] customer export failed", error);
    return new Response(code, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
