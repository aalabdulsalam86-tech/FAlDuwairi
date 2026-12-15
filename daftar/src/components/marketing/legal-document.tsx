import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle } from "lucide-react";
import { formatDate } from "@/lib/format";
import { Container } from "./section";
import { CONTENT_UPDATED } from "./site";
import type { LegalSection } from "./content";

/** Privacy policy / terms layout. Always opens with the "draft, needs a lawyer" notice. */
export async function LegalDocument({ title, sections }: { title: string; sections: readonly LegalSection[] }) {
  const t = await getTranslations("landing.legal");
  const locale = await getLocale();
  return (
    <Container className="max-w-3xl py-12 sm:py-16">
      <div role="note" className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-warning-text">
        <AlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
        <p>
          <strong className="font-bold">{t("draftTitle")}:</strong> {t("draftNotice")}
        </p>
      </div>
      <h1 className="mt-8 text-3xl font-bold sm:text-4xl">{title}</h1>
      <p className="mt-2 text-sm text-muted">
        {t("updated", { date: formatDate(CONTENT_UPDATED, locale, { style: "medium" }) })}
      </p>

      <nav aria-labelledby="legal-contents" className="mt-8 rounded-xl border border-border bg-surface p-5">
        <h2 id="legal-contents" className="text-sm font-semibold">
          {t("contents")}
        </h2>
        <ol className="mt-2 grid gap-x-6 sm:grid-cols-2">
          {sections.map((s, i) => (
            <li key={s.title}>
              <a href={`#section-${i + 1}`} className="inline-flex min-h-10 items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline">
                <span className="num">{i + 1}.</span>
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="mt-4">
        {sections.map((s, i) => (
          <section key={s.title} id={`section-${i + 1}`} aria-labelledby={`section-${i + 1}-title`} className="scroll-mt-24 pt-8">
            <h2 id={`section-${i + 1}-title`} className="text-xl font-bold">
              <span className="num">{i + 1}.</span> {s.title}
            </h2>
            <div className="mt-3 space-y-3 leading-relaxed text-foreground/90">
              {s.body?.map((p) => <p key={p}>{p}</p>)}
              {s.list ? (
                <ul className="list-disc space-y-1.5 ps-5 marker:text-muted">
                  {s.list.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : null}
              {s.after?.map((p) => <p key={p}>{p}</p>)}
            </div>
          </section>
        ))}
      </div>
    </Container>
  );
}
