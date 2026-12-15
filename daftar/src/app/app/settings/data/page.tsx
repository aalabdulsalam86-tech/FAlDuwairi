import { getTranslations } from "next-intl/server";
import { Check } from "lucide-react";
import { can, requireBusiness, type Permission } from "@/server/context";
import { hasFeature } from "@/lib/entitlements";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { ExportButton } from "../_components/export-button";

const ITEMS: { key: "customers" | "orders" | "payments" | "expenses" | "products" | "invoices"; permission: Permission }[] = [
  { key: "customers", permission: "customers.read" },
  { key: "orders", permission: "orders.read" },
  { key: "payments", permission: "payments.read" },
  { key: "expenses", permission: "expenses.read" },
  { key: "products", permission: "products.read" },
  { key: "invoices", permission: "invoices.read" },
];

export default async function DataExportPage() {
  const ctx = await requireBusiness("data.export");
  const t = await getTranslations("settings.data");
  if (!hasFeature(ctx.entitlements, "export")) return <UpgradePrompt feature="export" canManageBilling={can(ctx, "billing.manage")} />;
  const items = ITEMS.filter((i) => can(ctx, i.permission));
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription className="mt-1">{t("description")}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="font-medium">{t("includes")}</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {items.map((i) => (
            <li key={i.key} className="flex items-center gap-2">
              <Check className="size-4 shrink-0 text-success" aria-hidden />
              {t(`items.${i.key}`)}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">
          {items.length < ITEMS.length ? `${t("permissionNote")} ` : null}
          {t("notIncluded")}
        </p>
      </CardContent>
      <CardFooter className="justify-end">
        <ExportButton />
      </CardFooter>
    </Card>
  );
}
