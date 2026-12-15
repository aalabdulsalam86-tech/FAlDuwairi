import Link from "next/link";
import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { FEATURE_MIN_PLAN, type Feature } from "@/lib/entitlements";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/**
 * Respectful upgrade prompt shown in place of a feature the plan does not include, or when a plan limit
 * (products, team members) is reached: then pass `description` and no `feature`.
 */
export function UpgradePrompt({
  feature,
  description,
  canManageBilling = true,
  href,
}: {
  feature?: Feature;
  description?: string;
  canManageBilling?: boolean;
  href?: string;
}) {
  const t = useTranslations("common");
  const tp = useTranslations("statuses.plan");
  return (
    <Card className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-secondary-soft text-secondary-foreground">
        <Lock className="size-5" />
      </span>
      <p className="font-semibold">{feature ? t("featureLocked") : t("planLimitReached")}</p>
      <p className="max-w-sm text-sm text-muted">{description ?? (feature ? t("upgradeTo", { plan: tp(FEATURE_MIN_PLAN[feature]) }) : t("upgradeGeneric"))}</p>
      {canManageBilling ? (
        <Button asChild>
          <Link href={href ?? (feature ? `/app/subscription?feature=${feature}` : "/app/subscription")}>{t("upgrade")}</Link>
        </Button>
      ) : null}
    </Card>
  );
}
