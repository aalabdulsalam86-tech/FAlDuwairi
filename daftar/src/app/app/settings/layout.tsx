import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { can, requireBusiness } from "@/server/context";
import { PageHeader } from "@/components/ui/page-header";
import { SettingsNav, type SettingsNavGroup } from "./_components/settings-nav";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings.meta");
  return { title: t("title") };
}

/** Settings shell: business sections need business.manage; personal sections are open to every member. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireBusiness();
  const t = await getTranslations("settings");
  const manage = can(ctx, "business.manage");
  const groups: SettingsNavGroup[] = [
    {
      label: t("groups.business"),
      items: [
        manage && { href: "/app/settings/business", label: t("nav.business"), icon: "business" as const },
        manage && { href: "/app/settings/delivery", label: t("nav.delivery"), icon: "delivery" as const },
        manage && { href: "/app/settings/invoices", label: t("nav.invoices"), icon: "invoices" as const },
        manage && { href: "/app/settings/templates", label: t("nav.templates"), icon: "templates" as const },
        can(ctx, "data.export") && { href: "/app/settings/data", label: t("nav.data"), icon: "data" as const },
      ].filter((x): x is Exclude<typeof x, false> => Boolean(x)),
    },
    {
      label: t("groups.account"),
      items: [
        { href: "/app/settings/profile", label: t("nav.profile"), icon: "profile" as const },
        { href: "/app/settings/security", label: t("nav.security"), icon: "security" as const },
        { href: "/app/settings/danger", label: t("nav.danger"), icon: "danger" as const },
      ],
    },
  ].filter((g) => g.items.length > 0);

  return (
    <div>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="grid gap-5 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start">
        <SettingsNav label={t("nav.label")} groups={groups} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
