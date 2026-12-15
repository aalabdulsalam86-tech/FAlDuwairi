import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { listAnnouncements, requireAdmin } from "@/server/services/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/format";
import { AdminTable, Td } from "../_components/admin-table";
import { AnnouncementForm, AnnouncementToggle } from "../_components/announcement-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("announcements") };
}

const LEVEL_TONE = { info: "info", warning: "warning", critical: "danger" } as const;

export default async function AdminAnnouncementsPage() {
  await requireAdmin();
  const t = await getTranslations("admin.announcements");
  const locale = await getLocale();
  const rows = await listAnnouncements();
  const now = new Date().getTime();

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("title")} description={t("description")} />
      <Card>
        <CardHeader>
          <CardTitle>{t("new")}</CardTitle>
        </CardHeader>
        <CardContent>
          <AnnouncementForm />
        </CardContent>
      </Card>
      {rows.length === 0 ? (
        <Card>
          <EmptyState title={t("empty")} />
        </Card>
      ) : (
        <AdminTable head={[t("announcement"), t("level"), t("window"), t("state"), ""]}>
          {rows.map((a) => {
            const ended = a.endsAt !== null && a.endsAt.getTime() <= now;
            const live = a.isActive && a.startsAt.getTime() <= now && !ended;
            const state = live ? "live" : !a.isActive ? "draft" : ended ? "ended" : "scheduled";
            return (
              <tr key={a.id}>
                <Td className="max-w-md">
                  <p className="font-medium" lang="ar" dir="rtl">{a.titleAr}</p>
                  <p className="text-xs text-muted" lang="ar" dir="rtl">{a.bodyAr}</p>
                  <p className="mt-1 font-medium" lang="en" dir="ltr">{a.titleEn}</p>
                  <p className="text-xs text-muted" lang="en" dir="ltr">{a.bodyEn}</p>
                </Td>
                <Td><Badge tone={LEVEL_TONE[a.level]}>{t(`levels.${a.level}`)}</Badge></Td>
                <Td className="whitespace-nowrap text-xs">
                  {formatDate(a.startsAt, locale)} → {a.endsAt ? formatDate(a.endsAt, locale) : t("noEnd")}
                </Td>
                <Td>
                  <Badge tone={live ? "success" : "neutral"}>{t(`states.${state}`)}</Badge>
                </Td>
                <Td><AnnouncementToggle id={a.id} active={a.isActive} /></Td>
              </tr>
            );
          })}
        </AdminTable>
      )}
    </div>
  );
}
