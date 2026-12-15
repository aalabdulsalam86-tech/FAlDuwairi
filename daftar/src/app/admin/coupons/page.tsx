import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { listCoupons, requireAdmin } from "@/server/services/admin";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { formatDate } from "@/lib/format";
import { toDecimalString } from "@/lib/money";
import { AdminTable, Td } from "../_components/admin-table";
import { CouponDialog, CouponRowActions, type CouponFormValues } from "../_components/coupon-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("coupons") };
}

/** yyyy-MM-dd of an instant in Kuwait time (UTC+3, no DST), for date inputs. */
function kuwaitDate(d: Date | null, endExclusive = false): string {
  if (!d) return "";
  const shifted = new Date(d.getTime() + 3 * 3_600_000 - (endExclusive ? 1 : 0));
  return shifted.toISOString().slice(0, 10);
}

export default async function AdminCouponsPage() {
  await requireAdmin();
  const t = await getTranslations("admin.coupons");
  const ts = await getTranslations("statuses");
  const locale = await getLocale();
  const coupons = await listCoupons();
  const plans = ["starter", "business", "pro"].map((id) => ({ id, name: ts(`plan.${id}` as never) }));
  const now = new Date().getTime();

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description")} actions={<CouponDialog plans={plans} />} />
      {coupons.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} />
        </Card>
      ) : (
        <AdminTable head={[t("code"), t("discount"), t("duration"), t("plans"), t("window"), t("redemptions"), t("state"), ""]}>
          {coupons.map((c) => {
            const initial: CouponFormValues = {
              code: c.code,
              kind: c.percentOff !== null ? "percent" : "amount",
              percentOff: c.percentOff !== null ? String(c.percentOff) : "",
              amountOff: c.amountOffMinor !== null ? toDecimalString(c.amountOffMinor, "KWD") : "",
              duration: c.duration,
              durationMonths: c.durationMonths !== null ? String(c.durationMonths) : "",
              plans: c.appliesToPlans,
              validFrom: kuwaitDate(c.validFrom),
              validUntil: kuwaitDate(c.validUntil, true),
              maxRedemptions: c.maxRedemptions !== null ? String(c.maxRedemptions) : "",
              isActive: c.isActive,
            };
            const expired = c.validUntil !== null && c.validUntil.getTime() <= now;
            const used = c.redeemedCount > 0 || c.checkouts > 0;
            return (
              <tr key={c.id}>
                <Td className="num ltr font-semibold">{c.code}</Td>
                <Td className="whitespace-nowrap">
                  {c.percentOff !== null ? <span className="num">{c.percentOff}%</span> : <Money minor={c.amountOffMinor} currency="KWD" locale={locale} />}
                </Td>
                <Td className="whitespace-nowrap">
                  {c.duration === "repeating" ? t("durationRepeating", { months: c.durationMonths ?? 0 }) : t(`durations.${c.duration}`)}
                </Td>
                <Td className="text-xs">{c.appliesToPlans.length === 0 ? t("allPlans") : c.appliesToPlans.map((p) => ts(`plan.${p}` as never)).join(" · ")}</Td>
                <Td className="whitespace-nowrap text-xs">
                  {c.validFrom ? formatDate(c.validFrom, locale) : t("now")} → {c.validUntil ? formatDate(c.validUntil, locale) : t("noEnd")}
                </Td>
                <Td className="num whitespace-nowrap">
                  {c.redeemedCount}
                  {c.maxRedemptions !== null ? ` / ${c.maxRedemptions}` : ""}
                </Td>
                <Td>
                  <Badge tone={c.isActive && !expired ? "success" : "neutral"}>{!c.isActive ? t("inactive") : expired ? t("expired") : t("active")}</Badge>
                </Td>
                <Td>
                  <div className="flex items-center gap-1">
                    <CouponDialog id={c.id} initial={initial} plans={plans} />
                    <CouponRowActions id={c.id} code={c.code} active={c.isActive} deletable={!used} />
                  </div>
                </Td>
              </tr>
            );
          })}
        </AdminTable>
      )}
    </div>
  );
}
