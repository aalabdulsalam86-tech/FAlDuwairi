import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ChevronLeft, Lock } from "lucide-react";
import { requireBusiness } from "@/server/context";
import { REPORT_KEYS, REPORTS, reportAccess, type ReportKey } from "@/server/services/reports";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("reports");
  return { title: t("title") };
}

/** Reports the member's role allows; ones the plan does not include are listed with a lock. */
export default async function ReportsPage() {
  const ctx = await requireBusiness();
  const t = await getTranslations("reports");
  const visible = REPORT_KEYS.map((key) => ({ key, access: reportAccess(ctx, key) })).filter(
    (r) => r.access.ok || r.access.reason === "plan",
  );
  if (visible.length === 0) redirect("/app/dashboard?denied=1");

  const groups = (["sales", "financial"] as const)
    .map((kind) => ({ kind, items: visible.filter((r) => REPORTS[r.key].kind === kind) }))
    .filter((g) => g.items.length > 0);

  return (
    <div>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.kind} aria-labelledby={`reports-${g.kind}`}>
            <h2 id={`reports-${g.kind}`} className="mb-2 text-sm font-semibold text-muted">
              {t(`kinds.${g.kind}`)}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map(({ key, access }) => (
                <li key={key}>
                  <ReportLink reportKey={key} locked={!access.ok} title={t(`list.${key}.title`)} description={t(`list.${key}.description`)} lockedLabel={t("locked")} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function ReportLink({
  reportKey,
  locked,
  title,
  description,
  lockedLabel,
}: {
  reportKey: ReportKey;
  locked: boolean;
  title: string;
  description: string;
  lockedLabel: string;
}) {
  return (
    <Link
      href={`/app/reports/${reportKey}`}
      className="flex h-full min-h-11 items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-xs hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 font-semibold">
          {title}
          {locked ? (
            <Badge tone="gold">
              <Lock className="size-3" aria-hidden />
              {lockedLabel}
            </Badge>
          ) : null}
        </span>
        <span className="mt-1 block text-sm text-muted">{description}</span>
      </span>
      <ChevronLeft className="mt-1 size-4 shrink-0 text-muted ltr:rotate-180" aria-hidden />
    </Link>
  );
}
