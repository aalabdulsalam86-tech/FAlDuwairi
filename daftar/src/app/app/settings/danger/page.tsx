import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { getSessionUser } from "@/server/auth";
import { can, requireBusiness } from "@/server/context";
import { getDeletionInfo, getSecurityInfo } from "@/server/services/account";
import { DELETE_ACCOUNT_WORDS } from "@/lib/validation/auth";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DeleteAccountCard, DeleteBusinessCard } from "../_components/danger-zone";

export default async function DangerZonePage() {
  const ctx = await requireBusiness();
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const [info, security] = await Promise.all([getDeletionInfo(user), getSecurityInfo()]);
  const locale = await getLocale();
  const t = await getTranslations("settings.danger");
  const isOwner = ctx.role === "owner" && ctx.business.ownerId === user.id && can(ctx, "business.delete");

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-lg font-semibold">{t("title")}</h2>
        <p className="text-sm text-muted">{t("description")}</p>
      </div>
      {isOwner ? (
        ctx.business.isDemo ? (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>{t("business.title")}</CardTitle>
                <CardDescription className="mt-1">{t("business.demo")}</CardDescription>
              </div>
            </CardHeader>
          </Card>
        ) : (
          <DeleteBusinessCard name={ctx.business.name} slug={ctx.business.slug} />
        )
      ) : null}
      <DeleteAccountCard
        word={locale === "en" ? DELETE_ACCOUNT_WORDS[1] : DELETE_ACCOUNT_WORDS[0]}
        email={security.email}
        hasPassword={info.hasPassword}
        owned={info.ownedBusinesses}
        otherMemberships={info.otherMemberships}
      />
    </div>
  );
}
