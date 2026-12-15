import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";
import { getMfaStatus, getSecurityInfo } from "@/server/services/account";
import { ChangePasswordCard, MfaCard, SessionsCard } from "../_components/security-cards";

export default async function SecuritySettingsPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const [info, mfa] = await Promise.all([getSecurityInfo(), getMfaStatus(user)]);
  return (
    <div className="flex flex-col gap-5">
      <ChangePasswordCard hasPassword={info.hasPassword} email={info.email} />
      <MfaCard enabled={mfa.enabled} factors={mfa.factors} />
      <SessionsCard />
    </div>
  );
}
