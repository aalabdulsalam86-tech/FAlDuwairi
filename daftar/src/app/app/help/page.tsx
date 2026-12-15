import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ChevronDown, LifeBuoy, MessagesSquare } from "lucide-react";
import { requireBusiness } from "@/server/context";
import { listMyTickets } from "@/server/services/support";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime } from "@/lib/format";
import { ContactForm } from "./_components/contact-form";
import { TICKET_TONE } from "./_components/ticket-tone";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("help");
  return { title: t("title") };
}

/** Questions are about features that exist today; each has q/a in both languages (messages/{ar,en}/help.json). */
const FAQ = {
  orders: ["create", "statuses", "drafts"],
  payments: ["difference", "mistake", "outstanding"],
  profit: ["estimated", "costs"],
  inventory: ["enable", "deduct"],
  whatsapp: ["how", "delivered"],
  plans: ["trial", "after", "downgrade", "billing"],
  data: ["export", "kept"],
  privacy: ["who", "staff", "cards"],
} as const;

export default async function HelpPage() {
  const ctx = await requireBusiness();
  const t = await getTranslations("help");
  const locale = await getLocale();
  const tickets = await listMyTickets(ctx);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("description")} />

      <section aria-labelledby="faq-title" className="flex flex-col gap-3">
        <h2 id="faq-title" className="text-lg font-semibold">
          {t("faq.title")}
        </h2>
        <div className="grid gap-3 lg:grid-cols-2">
          {(Object.keys(FAQ) as (keyof typeof FAQ)[]).map((section) => (
            <Card key={section}>
              <CardHeader>
                <CardTitle>{t(`faq.${section}.title`)}</CardTitle>
              </CardHeader>
              <CardContent className="pt-2">
                <ul className="flex flex-col divide-y divide-border">
                  {FAQ[section].map((q) => (
                    <li key={q}>
                      <details className="group py-1">
                        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md py-2 font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                          {t(`faq.${section}.${q}.q` as never)}
                          <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
                        </summary>
                        <p className="pb-3 text-sm leading-relaxed text-muted">{t(`faq.${section}.${q}.a` as never)}</p>
                      </details>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t("contact.title")}</CardTitle>
              <CardDescription>{t("contact.description")}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ContactForm />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("tickets.title")}</CardTitle>
          </CardHeader>
          {tickets.length === 0 ? (
            <EmptyState icon={<LifeBuoy />} title={t("tickets.empty")} description={t("tickets.emptyHint")} />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {tickets.map((tk) => (
                <li key={tk.id}>
                  <Link href={`/app/help/tickets/${tk.id}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-surface-2/60 sm:px-5">
                    <MessagesSquare className="size-5 shrink-0 text-muted" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium" dir="auto">
                        {tk.subject}
                      </span>
                      <span className="block text-xs text-muted">
                        {formatDateTime(tk.updatedAt, locale)} · {t("tickets.messages", { count: tk.messages })}
                      </span>
                    </span>
                    <Badge tone={TICKET_TONE[tk.status]}>{t(`tickets.status.${tk.status}`)}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
