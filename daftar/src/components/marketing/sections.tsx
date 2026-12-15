import Link from "next/link";
import { getTranslations } from "next-intl/server";
import {
  ArrowLeft,
  BarChart3,
  Boxes,
  Cake,
  CirclePlay,
  ClipboardList,
  Database,
  Download,
  Flower2,
  Gem,
  Gift,
  Languages,
  LifeBuoy,
  Lock,
  Mail,
  MessageCircle,
  Moon,
  PenLine,
  ReceiptText,
  Scissors,
  Shirt,
  SprayCan,
  TrendingUp,
  Truck,
  UserCog,
  Users,
  UtensilsCrossed,
  Wallet,
  FileLock2,
  CircleHelp,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CheckList, Container, Section, SectionHeading } from "./section";
import { landingContent } from "./content";

function IconTile({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary [&_svg]:size-5", className)}>
      <Icon aria-hidden />
    </span>
  );
}

const PROBLEM_ICONS: readonly LucideIcon[] = [MessageCircle, Wallet, CircleHelp];

export async function Problems() {
  const t = await getTranslations("landing.problems");
  const { problems } = await landingContent();
  return (
    <Section labelledBy="problems-title" tone="surface">
      <SectionHeading id="problems-title" eyebrow={t("eyebrow")} title={t("title")} />
      <ul className="mt-12 grid gap-4 md:grid-cols-3">
        {problems.items.map((item, i) => (
          <li key={item.title} className="rounded-xl border border-border bg-background p-6">
            <IconTile icon={PROBLEM_ICONS[i] ?? CircleHelp} className="bg-secondary-soft text-secondary-foreground" />
            <h3 className="mt-4 text-lg font-bold leading-snug">{item.title}</h3>
            <p className="mt-2 text-muted">{item.body}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const STEP_ICONS: readonly LucideIcon[] = [PenLine, Truck, TrendingUp];

export async function Steps() {
  const t = await getTranslations("landing.steps");
  const { steps } = await landingContent();
  return (
    <Section labelledBy="steps-title">
      <SectionHeading id="steps-title" eyebrow={t("eyebrow")} title={t("title")} />
      <div className="relative mt-12">
        <div aria-hidden className="pointer-events-none absolute inset-x-[16%] top-11 hidden border-t-2 border-dashed border-border-strong md:block" />
        <ol className="relative grid gap-4 md:grid-cols-3">
        {steps.items.map((step, i) => {
          const Icon = STEP_ICONS[i] ?? PenLine;
          return (
            <li key={step.title} className="relative rounded-xl border border-border bg-surface p-6 text-center shadow-[var(--shadow-card)]">
              <span className="relative mx-auto flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground [&_svg]:size-5">
                <Icon aria-hidden />
                <span className="num absolute -end-1.5 -top-1.5 flex size-6 items-center justify-center rounded-full bg-secondary text-xs font-bold text-[#3b2a08]">
                  {i + 1}
                </span>
              </span>
              <h3 className="mt-4 text-lg font-bold">{step.title}</h3>
              <p className="mt-2 text-muted">{step.body}</p>
            </li>
          );
        })}
        </ol>
      </div>
    </Section>
  );
}

export const FEATURE_KEYS = ["orders", "customers", "payments", "profit", "invoices", "inventory", "delivery", "reports"] as const;
const FEATURE_ICONS: Record<(typeof FEATURE_KEYS)[number], LucideIcon> = {
  orders: ClipboardList,
  customers: Users,
  payments: Wallet,
  profit: TrendingUp,
  invoices: ReceiptText,
  inventory: Boxes,
  delivery: Truck,
  reports: BarChart3,
};

/** The eight product areas. `compact` (landing) shows three points per card; the features page shows all. */
export async function FeatureGrid({ compact = false, headingLevel = "h3" }: { compact?: boolean; headingLevel?: "h2" | "h3" }) {
  const { features } = await landingContent();
  const Heading = headingLevel;
  return (
    <ul className={cn("grid gap-4 sm:grid-cols-2", compact ? "lg:grid-cols-4" : "lg:grid-cols-2")}>
      {FEATURE_KEYS.map((key) => {
        const f = features.items[key];
        return (
          <li key={key} id={compact ? undefined : key} className="scroll-mt-24 rounded-xl border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <IconTile icon={FEATURE_ICONS[key]} />
            <Heading className="mt-4 text-lg font-bold">{f.title}</Heading>
            <p className="mt-2 text-muted">{f.body}</p>
            <CheckList items={compact ? f.points.slice(0, 3) : f.points} className="mt-4" />
          </li>
        );
      })}
    </ul>
  );
}

const EXTRA_KEYS = ["whatsapp", "team", "theme", "language"] as const;
const EXTRA_ICONS: Record<(typeof EXTRA_KEYS)[number], LucideIcon> = { whatsapp: MessageCircle, team: UserCog, theme: Moon, language: Languages };

export async function FeatureExtras({ headingLevel = "h3" }: { headingLevel?: "h2" | "h3" }) {
  const t = await getTranslations("landing.features.extras");
  const { features } = await landingContent();
  const Heading = headingLevel;
  const Item = headingLevel === "h2" ? "h3" : "h4";
  return (
    <div className="mt-10 rounded-xl border border-border bg-surface-2 p-6">
      <Heading className="text-base font-bold">{t("title")}</Heading>
      <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {EXTRA_KEYS.map((key) => {
          const Icon = EXTRA_ICONS[key];
          const item = features.extras.items[key];
          return (
            <li key={key} className="flex gap-3">
              <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
              <div>
                <Item className="font-semibold">{item.title}</Item>
                <p className="mt-1 text-sm text-muted">{item.body}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export async function Features() {
  const t = await getTranslations("landing.features");
  return (
    <Section id="features" labelledBy="features-title">
      <SectionHeading id="features-title" eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")} />
      <div className="mt-12">
        <FeatureGrid compact />
      </div>
      <FeatureExtras />
      <div className="mt-8 text-center">
        <Button asChild variant="outline">
          <Link href="/features">
            {t("more")}
            <ArrowLeft aria-hidden className="ltr:rotate-180" />
          </Link>
        </Button>
      </div>
    </Section>
  );
}

const CATEGORY_KEYS = ["desserts", "perfumes", "abayas", "flowers", "handmade", "gifts", "food", "accessories"] as const;
const CATEGORY_ICONS: Record<(typeof CATEGORY_KEYS)[number], LucideIcon> = {
  desserts: Cake,
  perfumes: SprayCan,
  abayas: Shirt,
  flowers: Flower2,
  handmade: Scissors,
  gifts: Gift,
  food: UtensilsCrossed,
  accessories: Gem,
};

export async function Categories() {
  const t = await getTranslations("landing.categories");
  return (
    <Section labelledBy="categories-title" tone="surface">
      <SectionHeading id="categories-title" eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")} />
      <ul className="mx-auto mt-10 grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-4">
        {CATEGORY_KEYS.map((key) => {
          const Icon = CATEGORY_ICONS[key];
          return (
            <li key={key} className="flex items-center gap-3 rounded-lg border border-border bg-background px-3 py-3.5">
              <Icon aria-hidden className="size-5 shrink-0 text-primary" />
              <span className="text-sm font-medium">{t(`items.${key}`)}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export async function DemoCta() {
  const t = await getTranslations("landing.demoCta");
  const { demoCta } = await landingContent();
  return (
    <section aria-labelledby="demo-cta-title" className="py-16 sm:py-20">
      <Container>
        <div className="relative overflow-hidden rounded-2xl border border-primary/15 bg-primary-soft p-6 sm:p-10">
          <svg aria-hidden viewBox="0 0 200 200" className="absolute -bottom-16 -end-16 size-64 text-primary/10" fill="none">
            <path d="M60 30h60l40 40v90a10 10 0 0 1-10 10H60a10 10 0 0 1-10-10V40a10 10 0 0 1 10-10Z" stroke="currentColor" strokeWidth="10" />
            <path d="M120 30v30a10 10 0 0 0 10 10h30" stroke="currentColor" strokeWidth="10" />
            <path d="m80 115 18 18 34-40" stroke="currentColor" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="relative grid items-center gap-8 lg:grid-cols-[1.3fr_1fr]">
            <div>
              <h2 id="demo-cta-title" className="text-2xl font-bold text-primary-soft-foreground sm:text-3xl">
                {t("title")}
              </h2>
              <p className="mt-3 max-w-xl text-pretty text-foreground/80">{t("body")}</p>
              <Button asChild size="lg" className="mt-6">
                <Link href="/demo">
                  <CirclePlay aria-hidden />
                  {t("button")}
                </Link>
              </Button>
            </div>
            <CheckList items={demoCta.points} className="rounded-xl bg-surface/80 p-5 [&_li]:text-base" />
          </div>
        </div>
      </Container>
    </section>
  );
}

const SECURITY_KEYS = ["isolation", "https", "files", "roles", "export"] as const;
const SECURITY_ICONS: Record<(typeof SECURITY_KEYS)[number], LucideIcon> = {
  isolation: Database,
  https: Lock,
  files: FileLock2,
  roles: UserCog,
  export: Download,
};

export async function Security() {
  const t = await getTranslations("landing.security");
  return (
    <Section id="security" labelledBy="security-title">
      <SectionHeading id="security-title" eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")} />
      <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {SECURITY_KEYS.map((key) => (
          <li key={key} className="rounded-xl border border-border bg-surface p-5">
            <IconTile icon={SECURITY_ICONS[key]} />
            <h3 className="mt-3 font-bold">{t(`items.${key}.title`)}</h3>
            <p className="mt-1.5 text-sm text-muted">{t(`items.${key}.body`)}</p>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center">
        <Link href="/privacy" className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline">
          {t("privacyLink")}
        </Link>
      </p>
    </Section>
  );
}

export async function Support() {
  const t = await getTranslations("landing.support");
  return (
    <Section labelledBy="support-title" tone="surface">
      <SectionHeading id="support-title" eyebrow={t("eyebrow")} title={t("title")} />
      <ul className="mx-auto mt-10 grid max-w-4xl gap-4 md:grid-cols-2">
        <li className="flex flex-col rounded-xl border border-border bg-background p-6">
          <IconTile icon={LifeBuoy} />
          <h3 className="mt-4 text-lg font-bold">{t("inAppTitle")}</h3>
          <p className="mt-2 flex-1 text-muted">{t("inAppBody")}</p>
          <Button asChild variant="outline" className="mt-5 self-start">
            <Link href="/app/help">{t("inAppLink")}</Link>
          </Button>
        </li>
        <li className="flex flex-col rounded-xl border border-border bg-background p-6">
          <IconTile icon={Mail} />
          <h3 className="mt-4 text-lg font-bold">{t("contactTitle")}</h3>
          <p className="mt-2 flex-1 text-muted">{t("contactBody")}</p>
          <Button asChild variant="outline" className="mt-5 self-start">
            <Link href="/contact">{t("contactLink")}</Link>
          </Button>
        </li>
      </ul>
    </Section>
  );
}

/** Closing call to action on a deep green band (gold button, as on the brand's dark surfaces). */
export async function FinalCta({ headingId = "final-cta-title" }: { headingId?: string }) {
  const t = await getTranslations("landing");
  return (
    <section aria-labelledby={headingId} className="py-16 sm:py-20">
      <Container>
        <div className="relative overflow-hidden rounded-2xl bg-primary px-6 py-12 text-center text-primary-foreground dark:bg-primary-soft dark:text-primary-soft-foreground sm:px-12">
          <svg aria-hidden viewBox="0 0 400 200" preserveAspectRatio="none" className="absolute inset-0 size-full text-secondary/25" fill="none">
            <path d="M0 160 C 80 120, 160 190, 240 140 S 360 90, 400 120" stroke="currentColor" strokeWidth="1.5" />
            <path d="M0 180 C 90 140, 170 200, 250 160 S 370 110, 400 140" stroke="currentColor" strokeWidth="1" />
          </svg>
          <div className="relative">
            <h2 id={headingId} className="text-balance text-2xl font-bold sm:text-4xl">
              {t("finalCta.title")}
            </h2>
            <p className="mx-auto mt-3 max-w-xl opacity-90">{t("finalCta.body")}</p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" variant="gold" className="text-base">
                <Link href="/register">
                  {t("hero.primary")}
                  <ArrowLeft aria-hidden className="ltr:rotate-180" />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="border-current/40 bg-transparent text-base text-current hover:bg-white/10"
              >
                <Link href="/demo">{t("hero.secondary")}</Link>
              </Button>
            </div>
            <p className="mt-5 text-sm opacity-85">{t("hero.note")}</p>
          </div>
        </div>
      </Container>
    </section>
  );
}
