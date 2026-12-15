import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import { requireBusiness } from "@/server/context";
import { getMyTicket } from "@/server/services/support";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TicketReply } from "../../_components/ticket-reply";
import { TICKET_TONE } from "../../_components/ticket-tone";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("help.tickets");
  return { title: t("detailTitle") };
}

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireBusiness();
  const ticket = await getMyTicket(ctx, id);
  if (!ticket) notFound();
  const t = await getTranslations("help.tickets");
  const locale = await getLocale();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <PageHeader
        back={
          <Link href="/app/help" className="mb-1 inline-flex min-h-11 items-center gap-1 text-sm text-primary hover:underline">
            <ChevronRight className="size-4 ltr:rotate-180" aria-hidden />
            {t("back")}
          </Link>
        }
        title={<span dir="auto">{ticket.subject}</span>}
        description={formatDateTime(ticket.createdAt, locale)}
        actions={<Badge tone={TICKET_TONE[ticket.status]}>{t(`status.${ticket.status}`)}</Badge>}
      />
      <ol className="flex flex-col gap-3">
        {ticket.thread.map((m) => (
          <li key={m.id} className={cn("flex", m.isStaff ? "justify-end" : "justify-start")}>
            <Card className={cn("max-w-[85%]", m.isStaff && "border-primary/30 bg-primary-soft/40")}>
              <CardContent className="py-3">
                <p className="mb-1 text-xs font-medium text-muted">
                  {m.isStaff ? t("staff") : t("you")} · {formatDateTime(m.createdAt, locale)}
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
          <TicketReply ticketId={ticket.id} closed={ticket.status === "closed"} />
        </CardContent>
      </Card>
    </div>
  );
}
