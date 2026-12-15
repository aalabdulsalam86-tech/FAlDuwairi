import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeft, CirclePlay } from "lucide-react";
import { TRIAL_DAYS } from "@/lib/entitlements";
import { Button } from "@/components/ui/button";
import { Container } from "./section";
import { landingContent } from "./content";
import { ProductPreview } from "./product-preview";

export async function Hero() {
  const t = await getTranslations("landing.hero");
  const locale = (await getLocale()) === "en" ? "en" : "ar";
  const { preview } = await landingContent();
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden">
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[radial-gradient(70%_55%_at_50%_0%,var(--primary-soft),transparent_70%)]"
      />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[radial-gradient(var(--border-strong)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_75%)] opacity-60"
      />
      <Container className="grid items-center gap-12 pb-16 pt-10 sm:pt-16 lg:grid-cols-[1.15fr_1fr] lg:gap-8 lg:pb-24 lg:pt-20">
        <div className="text-center lg:text-start">
          <p className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-surface px-3 py-1 text-sm font-medium text-primary-soft-foreground shadow-sm">
            <span aria-hidden className="size-1.5 rounded-full bg-secondary" />
            {t("eyebrow")}
          </p>
          <h1 id="hero-title" className="mt-5 text-balance text-[2.3rem] font-bold leading-[1.2] text-foreground sm:text-5xl lg:text-[3.6rem]">
            {t.rich("title", { hl: (chunks) => <span className="text-primary">{chunks}</span> })}
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-pretty text-lg text-muted sm:text-xl lg:mx-0">{t("subtitle")}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center lg:justify-start">
            <Button asChild size="lg" className="text-base">
              <Link href="/register">
                {t("primary")}
                <ArrowLeft aria-hidden className="ltr:rotate-180" />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="text-base">
              <Link href="/demo">
                <CirclePlay aria-hidden />
                {t("secondary")}
              </Link>
            </Button>
          </div>
          <p className="mt-5 text-sm font-medium text-foreground">{t("note")}</p>
          <p className="mt-1 text-sm text-muted">{t("trial", { days: String(TRIAL_DAYS) })}</p>
        </div>
        <ProductPreview strings={preview} locale={locale} />
      </Container>
    </section>
  );
}
