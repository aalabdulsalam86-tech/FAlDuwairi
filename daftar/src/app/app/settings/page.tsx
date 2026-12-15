import { redirect } from "next/navigation";
import { can, requireBusiness } from "@/server/context";

export default async function SettingsIndex() {
  const ctx = await requireBusiness();
  redirect(can(ctx, "business.manage") ? "/app/settings/business" : "/app/settings/profile");
}
