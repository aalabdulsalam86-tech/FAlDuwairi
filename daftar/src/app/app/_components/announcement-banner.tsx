import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, Info, Megaphone } from "lucide-react";
import { getSessionUser } from "@/server/auth";
import { withUser } from "@/server/db";
import { cn } from "@/lib/utils";

interface AnnouncementRow {
  id: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  level: "info" | "warning" | "critical";
}

/**
 * Platform announcements published from /admin/announcements (active, inside their date window).
 * Server component for the app layout: `<AnnouncementBanner />` right above <main>.
 * RLS (announcements_read) already limits rows to active ones; the query repeats the window for clarity.
 */
export async function AnnouncementBanner() {
  const user = await getSessionUser();
  if (!user) return null;
  const rows = await withUser(user.id, (tx) => tx<AnnouncementRow[]>`
    select id, title_ar, title_en, body_ar, body_en, level from app.announcements
    where is_active and starts_at <= now() and (ends_at is null or ends_at > now())
    order by case level when 'critical' then 0 when 'warning' then 1 else 2 end, starts_at desc
    limit 3`);
  if (rows.length === 0) return null;
  const locale = await getLocale();
  const t = await getTranslations("admin.announcements");
  return (
    <div className="flex flex-col" aria-label={t("bannerLabel")} role="region">
      {rows.map((a) => {
        const Icon = a.level === "info" ? Megaphone : a.level === "warning" ? Info : AlertTriangle;
        return (
          <div
            key={a.id}
            role={a.level === "critical" ? "alert" : undefined}
            className={cn(
              "flex items-start gap-2 border-b px-4 py-2 text-sm",
              a.level === "info" && "border-info/20 bg-info-soft text-info",
              a.level === "warning" && "border-warning/30 bg-warning-soft text-warning-text",
              a.level === "critical" && "border-danger/30 bg-danger-soft text-danger-text",
            )}
          >
            <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">
              <span className="font-semibold">{locale === "ar" ? a.titleAr : a.titleEn}</span>
              <span className="ms-2">{locale === "ar" ? a.bodyAr : a.bodyEn}</span>
            </p>
          </div>
        );
      })}
    </div>
  );
}
