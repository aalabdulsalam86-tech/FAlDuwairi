"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/actions";
import { getProfile, getSessionUser } from "@/server/auth";
import { AppError } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";
import { supabaseServer } from "@/server/supabase";
import {
  assertAdmin,
  compPlan,
  createAnnouncement,
  deleteCoupon,
  extendTrial,
  saveCoupon,
  setAnnouncementActive,
  setBusinessSuspended,
  setCouponActive,
  setTicketStatus,
  setUserDisabled,
  staffReply,
} from "@/server/services/admin";

// ---------------------------------------------------------------------------
// Second factor (TOTP) for platform admins. Allowed at aal1: that is what it is for.
// ---------------------------------------------------------------------------

async function assertAdminAal1() {
  const user = await getSessionUser();
  if (!user) throw new AppError("unauthenticated");
  const profile = await getProfile();
  if (!profile?.isPlatformAdmin) throw new AppError("forbidden");
  return user;
}

export async function mfaEnrollAction() {
  return runAction(async () => {
    const user = await assertAdminAal1();
    await rateLimit(`mfa:enroll:${user.id}`, 10, 3600);
    const supabase = await supabaseServer();
    // Remove half-finished enrolments so a fresh QR code can be issued.
    const { data: factors } = await supabase.auth.mfa.listFactors();
    for (const f of factors?.all ?? []) {
      if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Daftar admin ${new Date().toISOString().slice(0, 16)}` });
    if (error || !data) throw new AppError("unknown", "mfa enroll failed");
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
  });
}

export async function mfaVerifyAction(factorId: string, code: string) {
  return runAction(async () => {
    const user = await assertAdminAal1();
    await rateLimit(`mfa:verify:${user.id}`, 10, 300);
    if (!/^\d{6}$/.test(code.trim())) throw new AppError("validation", "bad code", { fieldErrors: { code: "mfa.codeInvalid" } });
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    if (error) throw new AppError("validation", "mfa verify failed", { fieldErrors: { code: "mfa.codeWrong" } });
    revalidatePath("/admin", "layout");
    return null;
  });
}

// ---------------------------------------------------------------------------
// Admin changes (aal2 only). Each service function writes an audit log entry with the admin's id.
// ---------------------------------------------------------------------------

export async function suspendBusinessAction(raw: unknown) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await setBusinessSuspended(admin, raw);
    revalidatePath("/admin/businesses");
    return null;
  });
}

export async function disableUserAction(raw: unknown) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await setUserDisabled(admin, raw);
    revalidatePath("/admin/users");
    return null;
  });
}

export async function extendTrialAction(raw: unknown) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await extendTrial(admin, raw);
    revalidatePath("/admin/subscriptions");
    return null;
  });
}

export async function compPlanAction(raw: unknown) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await compPlan(admin, raw);
    revalidatePath("/admin/subscriptions");
    return null;
  });
}

export async function staffReplyAction(ticketId: string, raw: unknown) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await staffReply(admin, ticketId, raw);
    revalidatePath("/admin/support", "layout");
    return null;
  });
}

export async function ticketStatusAction(ticketId: string, status: string) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await setTicketStatus(admin, ticketId, status);
    revalidatePath("/admin/support", "layout");
    return null;
  });
}

export async function createAnnouncementAction(raw: unknown) {
  return runAction(async () => {
    const admin = await assertAdmin();
    const result = await createAnnouncement(admin, raw);
    revalidatePath("/admin/announcements");
    revalidatePath("/app", "layout");
    return result;
  });
}

export async function announcementActiveAction(id: string, active: boolean) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await setAnnouncementActive(admin, id, active);
    revalidatePath("/admin/announcements");
    revalidatePath("/app", "layout");
    return null;
  });
}

export async function saveCouponAction(id: string | null, raw: unknown) {
  return runAction(async () => {
    const admin = await assertAdmin();
    const result = await saveCoupon(admin, id, raw);
    revalidatePath("/admin/coupons");
    return result;
  });
}

export async function couponActiveAction(id: string, active: boolean) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await setCouponActive(admin, id, active);
    revalidatePath("/admin/coupons");
    return null;
  });
}

export async function deleteCouponAction(id: string) {
  return runAction(async () => {
    const admin = await assertAdmin();
    await deleteCoupon(admin, id);
    revalidatePath("/admin/coupons");
    return null;
  });
}
