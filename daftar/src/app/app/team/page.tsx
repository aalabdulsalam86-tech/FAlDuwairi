import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { MailPlus } from "lucide-react";
import { can, requireBusiness } from "@/server/context";
import { getTeam, type TeamMember } from "@/server/services/team";
import { formatDate } from "@/lib/format";
import { isInvitableRole } from "@/lib/validation/team";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { InvitationActions, InviteButton, MemberActions } from "./_components/team-dialogs";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("team");
  return { title: t("title") };
}

const STATUS_TONE = { active: "success", suspended: "warning", removed: "neutral" } as const;

export default async function TeamPage() {
  const ctx = await requireBusiness("team.manage");
  const t = await getTranslations("team");
  const tr = await getTranslations("statuses.role");
  const locale = await getLocale();
  const tz = ctx.business.timezone;
  const team = await getTeam(ctx);
  const { seats } = team;

  const manageable = (m: TeamMember) => !m.isOwner && !m.isSelf && isInvitableRole(m.role) && m.status !== "removed";

  return (
    <div>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={<InviteButton disabled={!seats.available} />}
      />

      <p className="mb-4 text-sm text-muted">
        <span className="num">
          {seats.limit === null ? t("seatsUnlimited", { used: seats.used }) : t("seats", { used: seats.used, limit: seats.limit })}
        </span>
      </p>

      {!seats.available && seats.limit !== null ? (
        <Card className="mb-5 flex flex-col gap-3 border-warning/40 bg-warning-soft p-4 sm:flex-row sm:items-center sm:justify-between" role="status">
          <div>
            <p className="font-semibold text-warning-text">{t("limitReached", { limit: seats.limit })}</p>
            <p className="mt-1 text-sm text-warning-text">{t("limitReachedHint")}</p>
          </div>
          {can(ctx, "billing.manage") ? (
            <Button asChild variant="outline" className="shrink-0">
              <Link href="/app/subscription?limit=users">{t("upgrade")}</Link>
            </Button>
          ) : null}
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{t("members")}</CardTitle>
          </CardHeader>
          <ul className="divide-y divide-border">
            {team.members.map((m) => {
              const name = m.name ?? t("noName");
              return (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary-soft-foreground"
                  >
                    {(m.name ?? m.email).trim().charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                      <span className="truncate">{name}</span>
                      {m.isSelf ? <Badge tone="info">{t("you")}</Badge> : null}
                    </p>
                    <p className="truncate text-sm text-muted" dir="ltr">
                      <bdi>{m.email}</bdi>
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone={m.isOwner ? "gold" : "primary"}>{tr(m.role)}</Badge>
                      {m.status !== "active" ? <Badge tone={STATUS_TONE[m.status]}>{t(`status.${m.status}`)}</Badge> : null}
                      <span className="num text-xs text-muted">{t("joined", { date: formatDate(m.createdAt, locale, { timeZone: tz }) })}</span>
                    </div>
                  </div>
                  {manageable(m) ? (
                    <MemberActions
                      member={{ id: m.id, name, role: m.role as Parameters<typeof MemberActions>[0]["member"]["role"], status: m.status === "suspended" ? "suspended" : "active" }}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("invitations")}</CardTitle>
          </CardHeader>
          {team.invitations.length === 0 ? (
            <EmptyState icon={<MailPlus />} title={t("noInvitations")} className="py-8" />
          ) : (
            <ul className="divide-y divide-border">
              {team.invitations.map((inv) => (
                <li key={inv.id} className="flex flex-col gap-2 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <p className="truncate font-medium" dir="ltr">
                      <bdi>{inv.email}</bdi>
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <Badge tone="primary">{tr(inv.role)}</Badge>
                      {inv.expired ? (
                        <Badge tone="warning">{t("expired")}</Badge>
                      ) : (
                        <span className="num text-xs text-muted">{t("expiresOn", { date: formatDate(inv.expiresAt, locale, { timeZone: tz }) })}</span>
                      )}
                    </div>
                    {inv.invitedByName ? <p className="mt-1 text-xs text-muted">{t("invitedBy", { name: inv.invitedByName })}</p> : null}
                  </div>
                  <InvitationActions invitation={{ id: inv.id, email: inv.email }} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
