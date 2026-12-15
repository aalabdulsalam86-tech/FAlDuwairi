import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import { getTicket, requireAdmin } from "@/server/services/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { StaffReply } from "../../_components/staff-reply";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.nav");
  return { title: t("support") };
}

const TONE = { open: "info", pending: "warning", closed: "neutral" } as const;

export default async function AdminTicketPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const ticket = await getTicket(id);
  if (!ticket) notFound();
  const t = await getTranslations("admin.support");
  const locale = await getLocale();

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <PageHeader
        back={
          <Link href="/admin/support" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-primary hover:underline">
            <ChevronRight className="size-4 ltr:rotate-180" aria-hidden />
            {t("back")}
          </Link>
        }
        title={<span dir="auto">{ticket.subject}</span>}
        description={
          <>
            <span className="ltr num">{ticket.userEmail}</span>
            {ticket.businessName ? <span dir="auto"> · {ticket.businessName}</span> : null}
          </>
        }
        actions={
          <div className="flex gap-1">
            <Badge tone={TONE[ticket.status]}>{t(`status.${ticket.status}`)}</Badge>
            {ticket.priority === "high" ? <Badge tone="danger">{t("priority")}</Badge> : null}
          </div>
        }
      />
      <ol className="flex flex-col gap-3">
        {ticket.thread.map((m) => (
          <li key={m.id} className={cn("flex", m.isStaff ? "justify-end" : "justify-start")}>
            <Card className={cn("max-w-[85%]", m.isStaff && "border-primary/30 bg-primary-soft/40")}>
              <CardContent className="py-3">
                <p className="mb-1 text-xs font-medium text-muted">
                  {m.isStaff ? t("staffLabel", { email: m.authorEmail }) : <span className="ltr num">{m.authorEmail}</span>} · {formatDateTime(m.createdAt, locale)}
                </p>
                <p className="text-sm leading-relaxed whitespace-pre-wrap" dir="auto">
                  {m.body}
                </p>
              </CardContent>
            </Card>
          </li>
        ))}
      </ol>
      <Card>
        <CardContent>
          <StaffReply ticketId={ticket.id} status={ticket.status} />
        </CardContent>
      </Card>
    </div>
  );
}
