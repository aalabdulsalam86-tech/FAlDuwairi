"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/server/auth";
import { assertBusiness } from "@/server/context";
import { AppError } from "@/server/errors";
import {
  cancelMfaEnrollment,
  changePassword,
  confirmMfaEnrollment,
  deleteAccount,
  removeMfaFactor,
  runFlow,
  startMfaEnrollment,
} from "@/server/services/account";
import {
  deleteBusiness,
  removeBusinessLogo,
  saveTemplateSetting,
  updateBusinessLogo,
  updateBusinessProfile,
  updateDeliverySettings,
  updateInvoiceSettings,
  updateProfile,
} from "@/server/services/settings";
import type { FlowResult } from "@/lib/validation/auth";

async function signedInUser() {
  const user = await getSessionUser();
  if (!user) throw new AppError("unauthenticated");
  return user;
}

/* Business-level settings (business.manage) ------------------------------------------------------ */

export async function updateBusinessProfileAction(raw: unknown): Promise<FlowResult> {
  return runFlow(async () => {
    const ctx = await assertBusiness("business.manage");
    await updateBusinessProfile(ctx, raw);
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function uploadLogoAction(form: FormData): Promise<FlowResult<{ logoUrl: string | null }>> {
  return runFlow(async () => {
    const ctx = await assertBusiness("business.manage");
    const result = await updateBusinessLogo(ctx, form.get("logo"));
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function removeLogoAction(): Promise<FlowResult> {
  return runFlow(async () => {
    const ctx = await assertBusiness("business.manage");
    await removeBusinessLogo(ctx);
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function updateDeliveryAction(raw: unknown): Promise<FlowResult> {
  return runFlow(async () => {
    const ctx = await assertBusiness("business.manage");
    await updateDeliverySettings(ctx, raw);
    revalidatePath("/app/settings/delivery");
    return null;
  });
}

export async function updateInvoicesAction(raw: unknown): Promise<FlowResult> {
  return runFlow(async () => {
    const ctx = await assertBusiness("business.manage");
    await updateInvoiceSettings(ctx, raw);
    revalidatePath("/app/settings/invoices");
    return null;
  });
}

export async function saveTemplateAction(raw: unknown): Promise<FlowResult> {
  return runFlow(async () => {
    const ctx = await assertBusiness("business.manage");
    await saveTemplateSetting(ctx, raw);
    revalidatePath("/app/settings/templates");
    return null;
  });
}

/* Personal settings (every member) ---------------------------------------------------------------- */

export async function updateProfileAction(raw: unknown): Promise<FlowResult<{ locale: "ar" | "en"; theme: string }>> {
  return runFlow(async () => {
    const user = await signedInUser();
    const result = await updateProfile(user, raw);
    revalidatePath("/", "layout");
    return result;
  });
}

export async function changePasswordAction(raw: unknown): Promise<FlowResult> {
  return runFlow(async () => changePassword(await signedInUser(), raw));
}

export async function startMfaAction(): Promise<FlowResult<{ factorId: string; qr: string; secret: string }>> {
  return runFlow(async () => startMfaEnrollment(await signedInUser()));
}

export async function confirmMfaAction(factorId: string, raw: unknown): Promise<FlowResult> {
  return runFlow(async () => {
    await confirmMfaEnrollment(await signedInUser(), factorId, raw);
    revalidatePath("/app/settings/security");
    return null;
  });
}

export async function cancelMfaAction(factorId: string): Promise<FlowResult> {
  return runFlow(async () => {
    await signedInUser();
    return cancelMfaEnrollment(factorId);
  });
}

export async function removeMfaAction(factorId: string): Promise<FlowResult> {
  return runFlow(async () => {
    await removeMfaFactor(await signedInUser(), factorId);
    revalidatePath("/app/settings/security");
    return null;
  });
}

/* Danger zone ------------------------------------------------------------------------------------- */

export async function deleteBusinessAction(raw: unknown): Promise<FlowResult<{ redirectTo: string }>> {
  return runFlow(async () => {
    const ctx = await assertBusiness("business.delete");
    const result = await deleteBusiness(ctx, raw);
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function deleteAccountAction(raw: unknown): Promise<FlowResult<{ redirectTo: string }>> {
  return runFlow(async () => deleteAccount(await signedInUser(), raw));
}
