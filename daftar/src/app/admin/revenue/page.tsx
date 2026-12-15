import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { requireAdmin, revenueByMonth } from "@/server/services/admin";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Money } from "@/components/app/money";
import { formatNumber } from "@/lib/format";
import { sumMinor } from "@/lib/money";
import { AdminTable, Stat, Td } from "../_components/admin-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("revenue") };
}

/** Daftar's own subscription revenue (System A billing_transactions), by month in Kuwait time. */
export default async function AdminRevenuePage() {
  await requireAdmin();
  const t = await getTranslations("admin.revenue");
  const locale = await getLocale();
  const months = await revenueByMonth(12);
  const total = sumMinor(months.map((m) => m.netMinor));

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label={t("net12")} value={<Money minor={total} currency="KWD" locale={locale} />} />
        <Stat label={t("payments12")} value={formatNumber(months.reduce((s, m) => s + m.payments, 0), locale)} />
        <Stat label={t("failed12")} value={formatNumber(months.reduce((s, m) => s + m.failed, 0), locale)} />
      </div>
      {months.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} />
        </Card>
      ) : (
        <AdminTable head={[t("month"), t("succeeded"), t("refunded"), t("net"), t("payments"), t("failed")]}>
          {months.map((m) => (
            <tr key={m.month}>
              <Td className="num whitespace-nowrap">{m.month}</Td>
              <Td><Money minor={m.succeededMinor} currency="KWD" locale={locale} /></Td>
              <Td><Money minor={m.refundedMinor} currency="KWD" locale={locale} /></Td>
              <Td className="font-semibold"><Money minor={m.netMinor} currency="KWD" locale={locale} /></Td>
              <Td className="num">{m.payments}</Td>
              <Td className="num">{m.failed}</Td>
            </tr>
          ))}
        </AdminTable>
      )}
      <p className="text-xs text-muted">{t("note")}</p>
    </div>
  );
}
