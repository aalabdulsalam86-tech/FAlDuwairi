import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { LifeBuoy } from "lucide-react";
import { CONTACT_LIMITS } from "@/server/services/contact";
import { Container, SectionHeading } from "@/components/marketing/section";
import { marketingMetadata } from "@/components/marketing/seo";
import { ContactForm } from "./_components/contact-form";

export function generateMetadata(): Promise<Metadata> {
  return marketingMetadata("contact", "/contact");
}

/** When this request rendered the form; the service drops submissions sent back implausibly fast. */
function formRenderedAt(): number {
  return Date.now();
}

export default async function ContactPage() {
  const [t, te] = await Promise.all([getTranslations("landing.contact"), getTranslations("errors")]);
  const min = String(CONTACT_LIMITS.messageMin);
  const strings = {
    name: t("name"),
    contact: t("contact"),
    contactHint: t("contactHint"),
    message: t("message"),
    messageHint: t("messageHint"),
    honeypot: t("honeypot"),
    submit: t("submit"),
    sending: t("sending"),
    successTitle: t("successTitle"),
    successBody: t("successBody"),
    sendAnother: t("sendAnother"),
    privacyNote: t("privacyNote"),
    privacyLink: t("privacyLink"),
    errors: {
      requiredField: te("requiredField"),
      tooLong: te("tooLong"),
      invalidContact: t("errors.invalidContact"),
      messageTooShort: t("errors.messageTooShort", { min }),
      validation: te("validation"),
      rate_limited: te("rate_limited"),
      unknown: te("unknown"),
    },
  };
  return (
    <Container className="py-12 sm:py-16">
      <SectionHeading as="h1" id="contact-title" eyebrow={t("eyebrow")} title={t("heading")} subtitle={t("intro")} />
      <div className="mx-auto mt-10 grid max-w-5xl gap-6 lg:grid-cols-[1.6fr_1fr]">
        <section aria-labelledby="contact-form-title" className="rounded-2xl border border-border bg-surface p-5 shadow-[var(--shadow-card)] sm:p-8">
          <h2 id="contact-form-title" className="mb-6 text-xl font-bold">
            {t("formTitle")}
          </h2>
          <ContactForm strings={strings} startedAt={formRenderedAt()} limits={CONTACT_LIMITS} />
        </section>
        <aside aria-labelledby="contact-other-title" className="h-fit rounded-2xl border border-border bg-surface-2 p-6">
          <h2 id="contact-other-title" className="text-lg font-bold">
            {t("otherTitle")}
          </h2>
          <div className="mt-4 flex gap-3">
            <LifeBuoy aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
            <div>
              <p className="text-muted">{t("otherInApp")}</p>
              <Link href="/app/help" className="mt-2 inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline">
                {t("otherInAppLink")}
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </Container>
  );
}
