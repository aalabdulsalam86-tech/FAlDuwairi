import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getProfile } from "@/server/auth";
import { Notice } from "@/app/(auth)/_components/notice";
import { ProfileForm } from "../_components/profile-form";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ProfileSettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const profile = await getProfile();
  if (!profile) redirect("/login");
  const sp = await searchParams;
  const t = await getTranslations("settings.profile");
  const initial = { fullName: profile.fullName ?? "", locale: profile.locale, theme: profile.theme };
  return (
    <div className="flex flex-col gap-4">
      {sp.notice === "email_changed" ? <Notice tone="success">{t("emailChanged")}</Notice> : null}
      <ProfileForm key={JSON.stringify(initial)} initial={initial} email={profile.email} />
    </div>
  );
}
