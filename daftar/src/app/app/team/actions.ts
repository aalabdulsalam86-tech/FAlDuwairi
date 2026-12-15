"use server";

import { revalidatePath } from "next/cache";
import { getTranslations } from "next-intl/server";
import { assertBusiness, type BusinessContext } from "@/server/context";
import { runAction } from "@/server/actions";
import { env } from "@/server/env";
import { escapeHtml, sendEmail } from "@/server/email";
import { rateLimit } from "@/server/rate-limit";
import {
  changeMemberRole,
  inviteMember,
  removeMember,
  resendInvitation,
  revokeInvitation,
  setMemberStatus,
  type CreatedInvitation,
} from "@/server/services/team";
import { INVITE_TTL_DAYS } from "@/lib/validation/team";

export interface InviteResult {
  link: string;
  email: string;
  emailSent: boolean;
}

/** Emails the invitation (console provider in development). The owner also gets the link to copy. */
async function deliver(ctx: BusinessContext, inv: CreatedInvitation): Promise<InviteResult> {
  const link = `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/invite/${inv.token}`;
  const t = await getTranslations("team.email");
  const tr = await getTranslations("statuses.role");
  const values = {
    business: ctx.business.name,
    inviter: ctx.profile.fullName ?? ctx.profile.email,
    role: tr(inv.role),
    days: INVITE_TTL_DAYS,
    email: inv.email,
  };
  const lines = [t("greeting"), t("body", values), link, t("expiry", values), t("ignore")];
  const html = `<div dir="auto" style="font-family:system-ui,sans-serif;line-height:1.7">
<p>${escapeHtml(t("greeting"))}</p>
<p>${escapeHtml(t("body", values))}</p>
<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:10px 18px;background:#145C4A;color:#fff;border-radius:8px;text-decoration:none">${escapeHtml(t("action"))}</a></p>
<p style="color:#555">${escapeHtml(t("expiry", values))}</p>
<p style="color:#888;font-size:13px">${escapeHtml(t("ignore"))}</p>
</div>`;
  let emailSent = true;
  try {
    await sendEmail({ to: inv.email, subject: t("subject", values), text: lines.join("\n\n"), html, idempotencyKey: `invite-${inv.id}-${inv.expiresAt.getTime()}` });
  } catch (error) {
    emailSent = false;
    console.error("[daftar] invitation email failed", error instanceof Error ? error.message : error);
  }
  return { link, email: inv.email, emailSent };
}

export async function inviteMemberAction(raw: unknown) {
  return runAction(async () => {
    const ctx = await assertBusiness("team.manage");
    await rateLimit(`invite:${ctx.userId}`, 30, 3600);
    const inv = await inviteMember(ctx, raw);
    revalidatePath("/app/team");
    return deliver(ctx, inv);
  });
}

export async function resendInvitationAction(invitationId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("team.manage");
    await rateLimit(`invite:${ctx.userId}`, 30, 3600);
    const inv = await resendInvitation(ctx, invitationId);
    revalidatePath("/app/team");
    return deliver(ctx, inv);
  });
}

export async function revokeInvitationAction(invitationId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("team.manage");
    await revokeInvitation(ctx, invitationId);
    revalidatePath("/app/team");
    return null;
  });
}

export async function changeRoleAction(memberId: string, role: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("team.manage");
    await changeMemberRole(ctx, memberId, role);
    revalidatePath("/app/team");
    return null;
  });
}

export async function setMemberStatusAction(memberId: string, status: "active" | "suspended") {
  return runAction(async () => {
    const ctx = await assertBusiness("team.manage");
    await setMemberStatus(ctx, memberId, status);
    revalidatePath("/app/team");
    return null;
  });
}

export async function removeMemberAction(memberId: string) {
  return runAction(async () => {
    const ctx = await assertBusiness("team.manage");
    await removeMember(ctx, memberId);
    revalidatePath("/app/team");
    return null;
  });
}
