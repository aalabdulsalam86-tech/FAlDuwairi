import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, BellOff, CalendarClock, ChevronLeft, CreditCard, Package, Wallet } from "lucide-react";
import { requireBusiness } from "@/server/context";
import { getNotificationPreferences, listNotifications, NOTIFICATION_TYPES, type NotificationType } from "@/server/services/notifications";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/app/pagination";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { openNotificationAction } from "./actions";
import { MarkAllReadButton, MarkReadButton } from "./_components/notification-buttons";
import { PreferencesForm } from "./_components/preferences-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("notifications");
  return { title: t("title") };
}

type SP = Record<string, string | string[] | undefined>;

const ICONS: Record<NotificationType, typeof Package> = {
  due_tomorrow: CalendarClock,
  overdue: AlertTriangle,
  unpaid: Wallet,
  low_stock: Package,
  subscription: CreditCard,
};

const isType = (v: string): v is NotificationType => (NOTIFICATION_TYPES as readonly string[]).includes(v);

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const ctx = await requireBusiness();
  const locale = await getLocale();
  const t = await getTranslations("notifications");
  const unreadOnly = sp.filter === "unread";
  const [list, preferences] = await Promise.all([
    listNotifications(ctx, locale, { page: typeof sp.page === "string" ? sp.page : undefined, unreadOnly }),
    getNotificationPreferences(ctx),
  ]);
  const filters = [
    { key: "all", label: t("filterAll"), href: "/app/notifications", active: !unreadOnly },
    { key: "unread", label: t("filterUnread"), href: "/app/notifications?filter=unread", active: unreadOnly },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        className="mb-0"
        title={t("title")}
        description={
          <>
            {t("description")} <span className="num font-medium text-foreground">{t("unreadCount", { count: list.unread })}</span>
          </>
        }
        actions={list.unread > 0 ? <MarkAllReadButton label={t("markAllRead")} doneLabel={t("markedAllRead")} /> : null}
      />

      <section aria-labelledby="notifications-list">
        <h2 id="notifications-list" className="sr-only">
          {t("title")}
        </h2>
        <nav aria-label={t("filterLabel")} className="mb-3 inline-flex rounded-lg border border-border bg-surface p-1">
          {filters.map((f) => (
            <Link
              key={f.key}
              href={f.href}
              aria-current={f.active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center gap-2 rounded-md px-4 text-sm font-medium",
                f.active ? "bg-primary-soft text-primary-soft-foreground" : "text-muted hover:text-foreground",
              )}
            >
              {f.label}
              {f.key === "unread" && list.unread > 0 ? (
                <Badge tone="primary" className="num">
                  {list.unread}
                </Badge>
              ) : null}
            </Link>
          ))}
        </nav>

        <Card>
          {list.rows.length === 0 ? (
            <EmptyState
              icon={<BellOff />}
              title={unreadOnly ? t("emptyUnreadTitle") : t("emptyTitle")}
              description={t("emptyDescription")}
            />
          ) : (
            <ul className="divide-y divide-border">
              {list.rows.map((n) => {
                const Icon = isType(n.type) ? ICONS[n.type] : Package;
                const unread = n.readAt === null;
                return (
                  <li key={n.id} className={cn("flex items-start gap-2 px-3 py-2 sm:px-4", unread && "bg-primary-soft/30")}>
                    <form action={openNotificationAction.bind(null, n.id)} className="min-w-0 flex-1">
                      <button
                        type="submit"
                        className="flex min-h-11 w-full items-start gap-3 rounded-md p-1 text-start hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                            unread ? "bg-primary-soft text-primary" : "bg-surface-2 text-muted",
                          )}
                          aria-hidden
                        >
                          <Icon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className={cn("text-sm", unread ? "font-semibold" : "font-medium")}>{n.title}</span>
                            {unread ? <Badge tone="primary">{t("unread")}</Badge> : null}
                          </span>
                          {n.body ? <span className="num mt-0.5 block text-sm text-muted">{n.body}</span> : null}
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted">
                            {isType(n.type) ? <span>{t(`types.${n.type}`)}</span> : null}
                            <span aria-hidden>·</span>
                            <time className="num" dateTime={n.createdAt.toISOString()}>
                              {formatDateTime(n.createdAt, locale, ctx.business.timezone)}
                            </time>
                          </span>
                        </span>
                        {n.link ? <ChevronLeft className="mt-2 size-4 shrink-0 text-muted ltr:rotate-180" aria-hidden /> : null}
                      </button>
                    </form>
                    {unread ? <MarkReadButton id={n.id} label={t("markRead")} title={n.title} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Pagination page={list.page} pages={list.pages} basePath="/app/notifications" params={sp} />
      </section>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>{t("preferences.title")}</CardTitle>
            <CardDescription>{t("preferences.description")}</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <PreferencesForm initial={preferences} />
        </CardContent>
      </Card>
    </div>
  );
}
