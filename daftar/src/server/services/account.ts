import "server-only";
import { createClient, type User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { strToU8, zipSync, type Zippable } from "fflate";
import type { z } from "zod";
import { env } from "@/server/env";
import { supabaseAdmin, supabaseServer } from "@/server/supabase";
import { getSessionState, type SessionUser } from "@/server/auth";
import { clientIp, rateLimit } from "@/server/rate-limit";
import { AppError, failure, toAppError } from "@/server/errors";
import { isUuid, withSystem, withUser, type Tx } from "@/server/db";
import { BUSINESS_COOKIE, can, tenantTx, type BusinessContext } from "@/server/context";
import { audit } from "@/server/services/common";
import { hasFeature } from "@/lib/entitlements";
import { toDecimalString } from "@/lib/money";
import { isLocale, LOCALE_COOKIE } from "@/i18n/config";
import { fieldErrors } from "@/lib/validation/common";
import { toCsv } from "@/lib/validation/settings";
import {
  changePasswordSchema,
  deleteAccountSchema,
  emailKey,
  emailOnlySchema,
  isRecentRecoveryAuth,
  loginSchema,
  mfaCodeSchema,
  registerSchema,
  resetPasswordSchema,
  safeNext,
  type AuthErrorCode,
  type FlowResult,
} from "@/lib/validation/auth";

/* -------------------------------------------------------------------------------------------------
 * Plumbing
 * -----------------------------------------------------------------------------------------------*/

/** Expected outcome of an auth/account flow (wrong password, code expired…), translated on the client. */
export class FlowError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(code);
    this.name = "FlowError";
  }
}

/** Like runAction, plus FlowError codes. Redirects thrown inside are passed through. */
export async function runFlow<T>(fn: () => Promise<T>): Promise<FlowResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof FlowError) return { ok: false, error: error.code, fieldErrors: error.fieldErrors };
    const appError = toAppError(error);
    if (appError.code === "validation" && appError.details?.fieldErrors) {
      return { ok: false, error: "validation", fieldErrors: appError.details.fieldErrors as Record<string, string> };
    }
    return failure(error);
  }
}

export function parseInput<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new AppError("validation", "input", { fieldErrors: fieldErrors(parsed.error) });
  return parsed.data;
}

/** Absolute URL of the PKCE callback with a safe `next`. Supabase only redirects to allowed URLs. */
export function callbackUrl(next: string): string {
  const url = new URL("/auth/callback", env().NEXT_PUBLIC_APP_URL);
  url.searchParams.set("next", safeNext(next));
  return url.toString();
}

/** Social sign-in buttons are shown only when the deployment enables them (NEXT_PUBLIC_AUTH_GOOGLE/APPLE=true). */
export function oauthProviders(): ("google" | "apple")[] {
  const out: ("google" | "apple")[] = [];
  if (process.env.NEXT_PUBLIC_AUTH_GOOGLE === "true") out.push("google");
  if (process.env.NEXT_PUBLIC_AUTH_APPLE === "true") out.push("apple");
  return out;
}

async function cookieLocale(): Promise<"ar" | "en"> {
  const v = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(v) ? v : "ar";
}

interface SupabaseAuthErrorLike {
  code?: string;
  status?: number;
}

/** Maps a Supabase Auth error that is not an expected outcome of the flow. Never logs tokens or passwords. */
function authFailure(error: SupabaseAuthErrorLike): never {
  const code = error.code ?? "";
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit" || error.status === 429) throw new AppError("rate_limited");
  if (code === "weak_password") throw new FlowError("weak_password", { password: "passwordWeakServer" });
  if (code === "same_password") throw new FlowError("same_password", { password: "samePassword" });
  if (code === "insufficient_aal") throw new FlowError("reauth_required");
  if (code === "session_not_found" || code === "no_authorization" || code === "bad_jwt" || code === "user_not_found") {
    throw new AppError("unauthenticated");
  }
  console.error("[daftar] auth request failed", { code, status: error.status });
  throw new AppError("unknown", `auth:${code}`);
}

/** Account-level audit entry (no business). Visible to platform admins only. */
async function auditAccount(tx: Tx, userId: string, action: string, data?: Record<string, unknown>): Promise<void> {
  await tx`insert into app.audit_logs (business_id, actor_id, action, entity_type, entity_id, data)
    values (null, ${userId}, ${action}, 'account', ${userId}, ${data ? tx.json(data as never) : null})`;
}

/**
 * Creates the profile row on first sign-in (or fills the name when it is still empty).
 * Name and language come from the sign-up metadata; the user id comes from the verified session.
 */
export async function ensureProfile(user: Pick<User, "id" | "email" | "user_metadata">): Promise<void> {
  if (!isUuid(user.id) || !user.email) return;
  const meta = (user.user_metadata ?? {}) as { full_name?: unknown; name?: unknown; locale?: unknown };
  const rawName = typeof meta.full_name === "string" ? meta.full_name : typeof meta.name === "string" ? meta.name : null;
  const fullName = rawName ? rawName.trim().slice(0, 120) || null : null;
  const locale = isLocale(meta.locale) ? meta.locale : await cookieLocale();
  await withUser(user.id, (tx) => tx`
    insert into app.profiles (id, email, full_name, locale) values (${user.id}, ${user.email!}, ${fullName}, ${locale})
    on conflict (id) do update set full_name = coalesce(app.profiles.full_name, excluded.full_name)`);
}

function hasVerifiedFactor(user: Pick<User, "factors">): boolean {
  return (user.factors ?? []).some((f) => f.status === "verified");
}

/* -------------------------------------------------------------------------------------------------
 * Sign in, sign up, verification, password reset
 * -----------------------------------------------------------------------------------------------*/

export async function loginWithPassword(raw: unknown): Promise<{ redirectTo: string }> {
  const input = parseInput(loginSchema, raw);
  const ip = await clientIp();
  await rateLimit(`login:ip:${ip}`, 30, 900);
  await rateLimit(`login:email:${emailKey(input.email)}`, 10, 900);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword({ email: input.email, password: input.password });
  if (error) {
    // Supabase reports "not confirmed" only after the password matched, so this reveals nothing to a stranger.
    if (error.code === "email_not_confirmed") throw new FlowError("email_not_confirmed");
    if (error.code === "invalid_credentials" || error.status === 400) throw new FlowError("invalid_credentials");
    authFailure(error);
  }
  await ensureProfile(data.user);
  const next = safeNext(input.next);
  return { redirectTo: hasVerifiedFactor(data.user) ? `/login/mfa?next=${encodeURIComponent(next)}` : next };
}

export async function registerAccount(raw: unknown): Promise<{ redirectTo: string }> {
  const input = parseInput(registerSchema, raw);
  const ip = await clientIp();
  await rateLimit(`register:ip:${ip}`, 10, 3600);
  await rateLimit(`register:email:${emailKey(input.email)}`, 5, 3600);
  const next = safeNext(input.next, "/onboarding");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: callbackUrl(next),
      data: { full_name: input.fullName, locale: await cookieLocale(), terms_accepted_at: new Date().toISOString() },
    },
  });
  if (error) {
    // An existing address gets the same answer as a new one (no account enumeration).
    if (error.code !== "user_already_exists" && error.code !== "email_exists") {
      if (error.code === "weak_password") throw new FlowError("weak_password", { password: "passwordWeakServer" });
      authFailure(error);
    }
  } else if (data.session && data.user) {
    // Projects without email confirmation sign the user in straight away.
    await ensureProfile(data.user);
    return { redirectTo: next };
  }
  return { redirectTo: `/verify-email?email=${encodeURIComponent(input.email)}` };
}

export async function resendVerification(raw: unknown): Promise<null> {
  const { email } = parseInput(emailOnlySchema, raw);
  const ip = await clientIp();
  await rateLimit(`resend:ip:${ip}`, 10, 3600);
  await rateLimit(`resend:email:${emailKey(email)}`, 3, 3600);
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: callbackUrl("/onboarding") } });
  if (error && (error.code === "over_email_send_rate_limit" || error.status === 429)) throw new AppError("rate_limited");
  if (error) console.error("[daftar] resend verification failed", { code: error.code, status: error.status });
  return null;
}

export async function sendPasswordReset(raw: unknown): Promise<null> {
  const { email } = parseInput(emailOnlySchema, raw);
  const ip = await clientIp();
  await rateLimit(`reset:ip:${ip}`, 10, 3600);
  await rateLimit(`reset:email:${emailKey(email)}`, 3, 3600);
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: callbackUrl("/reset-password") });
  if (error && (error.code === "over_email_send_rate_limit" || error.status === 429)) throw new AppError("rate_limited");
  // Unknown addresses and other failures look the same to the visitor.
  if (error) console.error("[daftar] password reset request failed", { code: error.code, status: error.status });
  return null;
}

/**
 * Whether this request's session was opened from a password recovery (or other email) link within the last hour,
 * read from the verified JWT's `amr` claim. Ordinary sign-in sessions must change the password with the current one.
 */
export async function isPasswordRecoverySession(): Promise<boolean> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return false;
  return isRecentRecoveryAuth((data.claims as { amr?: unknown }).amr);
}

/** Sets a new password after the recovery link signed the user in. Other sessions are signed out. */
export async function completePasswordReset(raw: unknown): Promise<{ redirectTo: string }> {
  const state = await getSessionState();
  if (!state) throw new FlowError("session_missing");
  if (state.mfaRequired) throw new FlowError("reauth_required");
  // Without this, any signed-in session (a borrowed device, a stolen cookie) could replace the password here
  // without knowing the current one, bypassing the check in changePassword().
  if (!(await isPasswordRecoverySession())) throw new FlowError("session_missing");
  const input = parseInput(resetPasswordSchema, raw);
  await rateLimit(`reset:update:${state.user.id}`, 10, 3600);
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.updateUser({ password: input.password });
  if (error) authFailure(error);
  await supabase.auth.signOut({ scope: "others" });
  await withUser(state.user.id, (tx) => auditAccount(tx, state.user.id, "account.password_reset"));
  return { redirectTo: "/app/dashboard" };
}

/** Checks a password without touching the current session (throwaway client; the extra session is revoked). */
async function passwordMatches(email: string, password: string): Promise<boolean> {
  const e = env();
  const client = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "invalid_credentials" || error.status === 400) return false;
    authFailure(error);
  }
  await client.auth.signOut({ scope: "local" });
  return true;
}

export async function changePassword(user: SessionUser, raw: unknown): Promise<null> {
  await rateLimit(`password:change:${user.id}`, 10, 3600);
  const input = parseInput(changePasswordSchema, raw);
  if (!(await passwordMatches(user.email, input.currentPassword))) {
    throw new FlowError("password_incorrect", { currentPassword: "passwordIncorrect" });
  }
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.updateUser({ password: input.password });
  if (error) authFailure(error);
  // Anyone else holding an old session is signed out; this device stays signed in.
  await supabase.auth.signOut({ scope: "others" });
  await withUser(user.id, (tx) => auditAccount(tx, user.id, "account.password_changed"));
  return null;
}

/* -------------------------------------------------------------------------------------------------
 * Two-factor authentication (TOTP)
 * -----------------------------------------------------------------------------------------------*/

export interface MfaStatus {
  enabled: boolean;
  factors: { id: string; name: string | null; createdAt: string }[];
  aal: "aal1" | "aal2";
}

/** Factor list straight from Supabase Auth (a server round trip, not the cookie copy). */
export async function getMfaStatus(user: SessionUser): Promise<MfaStatus> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) authFailure(error);
  const verified = data.totp;
  return {
    enabled: verified.length > 0,
    factors: verified.map((f) => ({ id: f.id, name: f.friendly_name ?? null, createdAt: f.created_at })),
    aal: user.aal,
  };
}

/** Starts TOTP enrolment: returns the QR code (SVG data URL, made locally from the otpauth URI) and the secret. */
export async function startMfaEnrollment(user: SessionUser): Promise<{ factorId: string; qr: string; secret: string }> {
  await rateLimit(`mfa:enroll:${user.id}`, 10, 3600);
  const supabase = await supabaseServer();
  const { data: list, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) authFailure(listError);
  if (list.totp.length > 0) throw new FlowError("mfa_already_enabled");
  // Abandoned enrolments would block a new one with the same name; remove them first.
  for (const f of list.all) {
    if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `Daftar ${randomBytes(2).toString("hex")}`,
    issuer: "Daftar",
  });
  if (error) {
    if (error.code === "mfa_totp_enroll_not_enabled" || error.code === "mfa_factor_name_conflict") throw new FlowError("mfa_unavailable");
    authFailure(error);
  }
  const svg = await QRCode.toString(data.totp.uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return { factorId: data.id, qr: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, secret: data.totp.secret };
}

export async function confirmMfaEnrollment(user: SessionUser, factorId: unknown, raw: unknown): Promise<null> {
  if (!isUuid(factorId)) throw new AppError("validation");
  const { code } = parseInput(mfaCodeSchema, raw);
  await rateLimit(`mfa:verify:${user.id}`, 10, 900);
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) {
    if (error.code === "mfa_verification_failed" || error.code === "mfa_challenge_expired") {
      throw new FlowError("mfa_invalid_code", { code: "mfaWrongCode" });
    }
    authFailure(error);
  }
  await withUser(user.id, (tx) => auditAccount(tx, user.id, "account.mfa_enabled"));
  return null;
}

export async function cancelMfaEnrollment(factorId: unknown): Promise<null> {
  if (!isUuid(factorId)) throw new AppError("validation");
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.mfa.listFactors();
  const factor = data?.all.find((f) => f.id === factorId);
  if (factor && factor.status === "unverified") await supabase.auth.mfa.unenroll({ factorId });
  return null;
}

/** Removing a verified factor needs a session that passed 2FA (aal2). */
export async function removeMfaFactor(user: SessionUser, factorId: unknown): Promise<null> {
  if (!isUuid(factorId)) throw new AppError("validation");
  if (user.aal !== "aal2") throw new FlowError("reauth_required");
  await rateLimit(`mfa:remove:${user.id}`, 10, 3600);
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) authFailure(error);
  // The session token still says aal2 until refreshed; refresh so it reflects the account again.
  await supabase.auth.refreshSession();
  await withUser(user.id, (tx) => auditAccount(tx, user.id, "account.mfa_disabled"));
  return null;
}

/** Second step of sign-in for accounts with 2FA. */
export async function verifyLoginMfa(raw: unknown, nextRaw: unknown): Promise<{ redirectTo: string }> {
  const next = safeNext(nextRaw);
  const state = await getSessionState();
  if (!state) throw new FlowError("session_missing");
  if (!state.mfaRequired) return { redirectTo: next };
  const { code } = parseInput(mfaCodeSchema, raw);
  await rateLimit(`mfa:login:${state.user.id}`, 10, 900);
  const supabase = await supabaseServer();
  const { data: list, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) authFailure(listError);
  const factor = list.totp[0];
  if (!factor) return { redirectTo: next };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (error) {
    if (error.code === "mfa_verification_failed" || error.code === "mfa_challenge_expired") {
      throw new FlowError("mfa_invalid_code", { code: "mfaWrongCode" });
    }
    authFailure(error);
  }
  return { redirectTo: next };
}

/* -------------------------------------------------------------------------------------------------
 * Account deletion
 * -----------------------------------------------------------------------------------------------*/

export interface DeletionInfo {
  ownedBusinesses: { id: string; name: string; members: number }[];
  otherMemberships: number;
  /** Email/password account: the password is asked again. Social-only accounts must have signed in recently. */
  hasPassword: boolean;
}

async function authUser(): Promise<User> {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new AppError("unauthenticated");
  return data.user;
}

function userHasPassword(user: User): boolean {
  const providers = (user.app_metadata?.providers as string[] | undefined) ?? [user.app_metadata?.provider as string | undefined];
  return providers.includes("email") || (user.identities ?? []).some((i) => i.provider === "email");
}

/** Whether the account has an email/password sign-in (social-only accounts have no password to change). */
export async function getSecurityInfo(): Promise<{ hasPassword: boolean; email: string }> {
  const auth = await authUser();
  return { hasPassword: userHasPassword(auth), email: auth.email ?? "" };
}

export async function getDeletionInfo(user: SessionUser): Promise<DeletionInfo> {
  const [auth, rows] = await Promise.all([
    authUser(),
    withUser(user.id, async (tx) => {
      const owned = await tx<{ id: string; name: string; members: number }[]>`
        select b.id, b.name,
               (select count(*)::int from app.business_members m where m.business_id = b.id and m.status = 'active') as members
        from app.businesses b
        where b.owner_id = ${user.id} and not b.is_demo and b.deleted_at is null
        order by b.created_at`;
      const [other] = await tx<{ count: number }[]>`
        select count(*)::int as count from app.business_members m join app.businesses b on b.id = m.business_id
        where m.user_id = ${user.id} and m.status = 'active' and b.owner_id <> ${user.id} and b.deleted_at is null`;
      return { owned, other: other?.count ?? 0 };
    }),
  ]);
  return { ownedBusinesses: rows.owned, otherMemberships: rows.other, hasPassword: userHasPassword(auth) };
}

/**
 * Deletes the signed-in account:
 * - owned businesses are soft deleted (deleted_at + suspended), so payment ledgers and invoices are retained;
 * - the demo business is purged; memberships in other businesses end; the subscription is cancelled at period end;
 * - the profile is soft deleted and its personal details scrubbed; then the Supabase Auth user is deleted.
 */
export async function deleteAccount(user: SessionUser, raw: unknown): Promise<{ redirectTo: string }> {
  await rateLimit(`account:delete:${user.id}`, 5, 3600);
  const input = parseInput(deleteAccountSchema, raw);
  const auth = await authUser();
  if (auth.id !== user.id) throw new AppError("unauthenticated");
  if (userHasPassword(auth)) {
    if (!input.password) throw new FlowError("password_incorrect", { password: "requiredField" });
    if (!(await passwordMatches(user.email, input.password))) throw new FlowError("password_incorrect", { password: "passwordIncorrect" });
  } else {
    const last = auth.last_sign_in_at ? Date.parse(auth.last_sign_in_at) : 0;
    if (Date.now() - last > 15 * 60 * 1000) throw new FlowError("reauth_required");
  }

  const info = await getDeletionInfo(user);
  if (info.ownedBusinesses.length > 0 && !input.deleteBusinesses) throw new FlowError("owns_businesses");

  // Trusted cleanup (subscriptions and other businesses' memberships are not writable by app_user).
  // Every statement is scoped by the verified session user id only.
  await withSystem(async (tx) => {
    for (const b of info.ownedBusinesses) {
      await audit(tx, { userId: user.id, business: { id: b.id } }, "business.deleted", "business", b.id, { reason: "account_deleted" });
    }
    await tx`update app.businesses set deleted_at = now(), status = 'suspended', suspended_reason = 'account_deleted'
      where owner_id = ${user.id} and not is_demo and deleted_at is null`;
    await tx`select set_config('app.allow_purge', 'on', true)`;
    await tx`delete from app.businesses where owner_id = ${user.id} and is_demo`;
    await tx`update app.business_members set status = 'removed' where user_id = ${user.id} and status = 'active'`;
    await tx`update app.invitations set revoked_at = now() where invited_by = ${user.id} and accepted_at is null and revoked_at is null`;
    await tx`update app.subscriptions set cancel_at_period_end = true, canceled_at = coalesce(canceled_at, now())
      where owner_id = ${user.id} and status in ('trialing', 'active', 'past_due')`;
    await tx`delete from app.notification_preferences where user_id = ${user.id}`;
    await tx`update app.profiles set deleted_at = now(), full_name = null, last_business_id = null,
      email = ${`deleted-${user.id}@deleted.invalid`} where id = ${user.id}`;
    await auditAccount(tx, user.id, "account.deleted", { businesses: info.ownedBusinesses.length });
  });

  // The profile is now marked deleted, so every session of this account counts as signed out (auth.ts).
  let { error } = await supabaseAdmin().auth.admin.deleteUser(user.id);
  if (error) ({ error } = await supabaseAdmin().auth.admin.deleteUser(user.id));
  if (error) console.error("[daftar] auth user deletion failed; profile already soft deleted", { code: error.code, status: error.status });

  const supabase = await supabaseServer();
  await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(BUSINESS_COOKIE);
  return { redirectTo: "/login?notice=account_deleted" };
}

/* -------------------------------------------------------------------------------------------------
 * Data export (one ZIP with CSV + JSON per dataset)
 * -----------------------------------------------------------------------------------------------*/

interface Dataset {
  name: string;
  columns: string[];
  rows: Record<string, unknown>[];
}

/** Adds a decimal column next to every *Minor money column ("totalMinor" 12500 → "total" "12.500"). */
function withDecimals(rows: Record<string, unknown>[], currency: string): Record<string, unknown>[] {
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = v;
      if (k.endsWith("Minor")) out[k.slice(0, -5)] = typeof v === "number" ? toDecimalString(v, currency) : null;
    }
    return out;
  });
}

function columnsOf(sample: string[], currencyColumns = true): string[] {
  return sample.flatMap((c) => (currencyColumns && c.endsWith("Minor") ? [c, c.slice(0, -5)] : [c]));
}

export async function buildBusinessExport(ctx: BusinessContext): Promise<{ fileName: string; bytes: Uint8Array<ArrayBuffer>; counts: Record<string, number> }> {
  if (!can(ctx, "data.export")) throw new AppError("forbidden");
  if (!hasFeature(ctx.entitlements, "export")) throw new AppError("plan_feature", "export", { feature: "export" });
  await rateLimit(`export:${ctx.userId}`, 10, 3600);
  const costs = can(ctx, "products.costs");
  const financial = can(ctx, "reports.financial");
  const b = ctx.business.id;
  const currency = ctx.business.currency;

  const datasets = await tenantTx(ctx, async (tx) => {
    const list: Dataset[] = [];
    const add = (name: string, columns: string[], rows: Record<string, unknown>[]) =>
      list.push({ name, columns: columnsOf(columns), rows: withDecimals(rows, currency) });

    if (can(ctx, "customers.read")) {
      const cols = ["id", "name", "phone", "whatsapp", "instagram", "email", "preferredLanguage", "marketingConsent", "notes", "createdAt", "updatedAt"];
      add("customers", cols, await tx`
        select id, name, phone, whatsapp, instagram, email, preferred_language, marketing_consent, notes, created_at, updated_at
        from app.customers where business_id = ${b} and deleted_at is null order by created_at`);
    }
    if (can(ctx, "orders.read")) {
      const profit = financial ? tx`, cogs_minor, cogs_complete, direct_costs_minor, net_sales_minor, gross_profit_minor, contribution_minor` : tx``;
      const cols = [
        "id", "orderNumber", "status", "channel", "priority", "customerId", "customerName", "customerPhone", "orderDate", "deliveryDate",
        "deliverySlot", "fulfillment", "deliveryAddress", "recipientName", "recipientPhone", "subtotalMinor", "discountMinor",
        "deliveryFeeMinor", "taxMinor", "totalMinor", "paidMinor", "refundedMinor", "outstandingMinor", "paymentStatus",
        ...(financial ? ["cogsMinor", "cogsComplete", "directCostsMinor", "netSalesMinor", "grossProfitMinor", "contributionMinor"] : []),
        "customerNotes", "createdAt", "confirmedAt", "completedAt", "cancelledAt", "cancelReason",
      ];
      add("orders", cols, await tx`
        select id, order_number, status, channel, priority, customer_id, customer_name, customer_phone, order_date, delivery_date,
               delivery_slot, fulfillment, delivery_address, recipient_name, recipient_phone, subtotal_minor, discount_minor,
               delivery_fee_minor, tax_minor, total_minor, paid_minor, refunded_minor, outstanding_minor, payment_status ${profit},
               customer_notes, created_at, confirmed_at, completed_at, cancelled_at, cancel_reason
        from app.orders where business_id = ${b} and deleted_at is null order by order_date, created_at`);
      const itemCols = ["id", "orderId", "orderNumber", "productId", "name", "options", "quantity", "unitPriceMinor", ...(costs ? ["unitCostMinor"] : []), "lineSubtotalMinor"];
      add("order_items", itemCols, await tx`
        select i.id, i.order_id, o.order_number, i.product_id, i.name, i.options, i.quantity, i.unit_price_minor
               ${costs ? tx`, i.unit_cost_minor` : tx``}, i.line_subtotal_minor
        from app.order_items i join app.orders o on o.id = i.order_id
        where i.business_id = ${b} and o.deleted_at is null order by o.order_date, o.created_at, i.sort`);
    }
    if (can(ctx, "payments.read")) {
      const cols = ["id", "orderId", "customerId", "kind", "amountMinor", "method", "status", "refundReason", "isDeposit", "reference", "note", "paidAt", "voidedAt", "voidReason", "createdAt"];
      add("payments", cols, await tx`
        select id, order_id, customer_id, kind, amount_minor, method, status, refund_reason, is_deposit, reference, note,
               paid_at, voided_at, void_reason, created_at
        from app.payments where business_id = ${b} order by paid_at`);
    }
    if (can(ctx, "expenses.read")) {
      const cols = ["id", "categoryAr", "categoryEn", "categoryKind", "amountMinor", "spentOn", "description", "supplier", "paymentMethod", "orderId", "notes", "createdAt"];
      add("expenses", cols, await tx`
        select e.id, c.name_ar as category_ar, c.name_en as category_en, c.kind as category_kind, e.amount_minor, e.spent_on,
               e.description, e.supplier, e.payment_method, e.order_id, e.notes, e.created_at
        from app.expenses e join app.expense_categories c on c.id = e.category_id
        where e.business_id = ${b} and e.deleted_at is null order by e.spent_on, e.created_at`);
    }
    if (can(ctx, "products.read")) {
      const cols = ["id", "nameAr", "nameEn", "sku", "barcode", "type", "priceMinor", ...(costs ? ["costMinor", "packagingCostMinor"] : []), "trackInventory", "stockQuantity", "isActive", "createdAt"];
      add("products", cols, await tx`
        select id, name_ar, name_en, sku, barcode, type, price_minor ${costs ? tx`, cost_minor, packaging_cost_minor` : tx``},
               track_inventory, stock_quantity, is_active, created_at
        from app.products where business_id = ${b} and deleted_at is null order by created_at`);
    }
    if (can(ctx, "invoices.read")) {
      const cols = ["id", "invoiceNumber", "orderId", "status", "issueDate", "dueDate", "language", "totalMinor", "voidedAt", "voidReason", "createdAt"];
      add("invoices", cols, await tx`
        select id, invoice_number, order_id, status, issue_date, due_date, language, total_minor, voided_at, void_reason, created_at
        from app.invoices where business_id = ${b} order by issue_date, created_at`);
    }
    const counts = Object.fromEntries(list.map((d) => [d.name, d.rows.length]));
    await audit(tx, ctx, "data.exported", "business", b, { counts });
    return list;
  });

  const exportedAt = new Date();
  const files: Zippable = {
    "README.txt": strToU8(
      [
        "Daftar data export",
        `Business: ${ctx.business.name} (${ctx.business.slug})`,
        `Exported at: ${exportedAt.toISOString()}`,
        `Currency: ${currency}. Columns ending in "Minor" are integer minor units (1 KWD = 1000); the column without`,
        "the suffix holds the same amount as a decimal. Dates and times are ISO 8601 (UTC for times).",
        "Each dataset is included twice: CSV (UTF-8, opens in Excel) and JSON.",
        "",
      ].join("\n"),
    ),
    "business.json": strToU8(
      JSON.stringify(
        { name: ctx.business.name, slug: ctx.business.slug, currency, country: ctx.business.country, timezone: ctx.business.timezone, exportedAt },
        null,
        2,
      ),
    ),
  };
  for (const d of datasets) {
    files[`${d.name}.csv`] = strToU8(toCsv(d.columns, d.rows));
    files[`${d.name}.json`] = strToU8(JSON.stringify(d.rows, null, 2));
  }
  const bytes = zipSync(files, { level: 6, mtime: exportedAt });
  const date = exportedAt.toISOString().slice(0, 10);
  return { fileName: `daftar-${ctx.business.slug}-${date}.zip`, bytes, counts: Object.fromEntries(datasets.map((d) => [d.name, d.rows.length])) };
}
