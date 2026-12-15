import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ShieldAlert } from "lucide-react";
import { getProfile, getSessionUser } from "@/server/auth";
import { supabaseServer } from "@/server/supabase";
import { Card, CardContent } from "@/components/ui/card";
import { MfaGate } from "./mfa-gate";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("admin.mfa");
  return { title: t("title") };
}

/** The admin area requires a second factor (aal2). This page sets one up or verifies it. */
export default async function AdminVerifyPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/admin");
  const profile = await getProfile();
  if (!profile?.isPlatformAdmin) notFound();
  if (user.aal === "aal2") redirect("/admin/dashboard");
  const t = await getTranslations("admin.mfa");
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.mfa.listFactors();
  const verified = (data?.totp ?? []).find((f) => f.status === "verified") ?? null;

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 py-6">
        <span className="flex size-12 items-center justify-center rounded-full bg-warning-soft text-warning-text">
          <ShieldAlert className="size-6" aria-hidden />
        </span>
        <div>
          <h1 className="text-xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted">{verified ? t("descriptionVerify") : t("descriptionSetup")}</p>
        </div>
        <MfaGate factorId={verified?.id ?? null} />
      </CardContent>
    </Card>
  );
}
