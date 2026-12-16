import { z } from "zod";
import { normalizeDigits } from "@/lib/money";

/**
 * Authentication input rules, shared by the forms (instant feedback) and the server actions (the real check).
 * Field error messages are keys: first looked up in `auth.fieldErrors`, then in `errors`.
 */

export const PASSWORD_MIN = 8;
/** bcrypt (Supabase Auth) only uses the first 72 bytes. */
export const PASSWORD_MAX = 72;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "requiredField")
  .max(254, "tooLong")
  .refine((v) => v.length === 0 || EMAIL_RE.test(v), "invalidEmail");

/** Same rule as Supabase Auth (config: min 8, letters and digits). */
export const passwordField = z
  .string()
  .min(1, "requiredField")
  .min(PASSWORD_MIN, "passwordTooShort")
  .max(PASSWORD_MAX, "passwordTooLong")
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), "passwordLettersDigits");

/** Login only checks presence: the rules may have changed since the password was set. */
const anyPassword = z.string().min(1, "requiredField").max(PASSWORD_MAX * 4, "passwordTooLong");

const nextField = z.string().max(512).optional().nullable();

export const loginSchema = z.object({
  email: emailField,
  password: anyPassword,
  next: nextField,
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(1, "requiredField").max(120, "tooLong"),
  email: emailField,
  password: passwordField,
  acceptTerms: z.preprocess((v) => v === true || v === "on" || v === "true", z.literal(true, "acceptTerms")),
  next: nextField,
});

export const emailOnlySchema = z.object({ email: emailField });

export const resetPasswordSchema = z
  .object({ password: passwordField, confirm: z.string().min(1, "requiredField") })
  .refine((v) => v.password === v.confirm, { message: "passwordMismatch", path: ["confirm"] });

export const changePasswordSchema = z
  .object({ currentPassword: anyPassword, password: passwordField, confirm: z.string().min(1, "requiredField") })
  .refine((v) => v.password === v.confirm, { message: "passwordMismatch", path: ["confirm"] })
  .refine((v) => v.password !== v.currentPassword, { message: "samePassword", path: ["password"] });

export const mfaCodeSchema = z.object({
  code: z
    .string()
    .transform((v) => normalizeDigits(v).replace(/\s|-/g, ""))
    .pipe(z.string().regex(/^[0-9]{6}$/, "mfaCode")),
});

/** Codes for expected auth outcomes, translated with `auth.errors.<code>` (falls back to `errors.<code>`). */
export const AUTH_ERROR_CODES = [
  "invalid_credentials",
  "email_not_confirmed",
  "weak_password",
  "same_password",
  "mfa_invalid_code",
  "mfa_already_enabled",
  "mfa_unavailable",
  "reauth_required",
  "password_incorrect",
  "confirmation_mismatch",
  "owns_businesses",
  "provider_disabled",
  "session_missing",
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

/** Result of auth/account actions: like ActionResult, with auth-specific error codes. */
export type FlowResult<T = null> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string>; details?: Record<string, unknown> };

/**
 * Only same-origin relative paths are accepted as a post-login destination (prevents open redirects:
 * "//evil.com", "/\\evil.com", "https://evil.com", control characters…). Anything else becomes the fallback.
 */
export function safeNext(raw: unknown, fallback = "/app/dashboard"): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  if (value.length === 0 || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // Backslashes and control characters are normalised differently by browsers: refuse them outright.
  if (/[\\\u0000-\u001f\u007f]/.test(value)) return fallback;
  try {
    const base = "http://daftar.invalid";
    const url = new URL(value, base);
    if (url.origin !== base) return fallback;
    // Never bounce back into the auth handlers themselves.
    if (url.pathname.startsWith("/auth/")) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}

/** How long after following a recovery link the password can be set without the current one. */
export const RECOVERY_SESSION_MAX_AGE_SECONDS = 60 * 60;

/** Authentication methods that prove control of the mailbox (the recovery email's token_hash or PKCE link). */
const RECOVERY_METHODS = new Set(["otp", "recovery", "magiclink"]);

/**
 * Whether a session's `amr` claim (Supabase: [{ method, timestamp }]) shows that it was opened from an email
 * link recently. Only such sessions may set a new password without the current one; a session from a normal
 * password or OAuth sign-in must use the change-password form, which asks for the current password.
 */
export function isRecentRecoveryAuth(amr: unknown, nowSeconds: number = Math.floor(Date.now() / 1000)): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    return (
      typeof method === "string" &&
      RECOVERY_METHODS.has(method) &&
      typeof timestamp === "number" &&
      timestamp <= nowSeconds + 60 &&
      nowSeconds - timestamp <= RECOVERY_SESSION_MAX_AGE_SECONDS
    );
  });
}

export interface PasswordStrength {
  /** 0 = empty, 1 = weak, 2 = fair, 3 = good, 4 = strong */
  score: 0 | 1 | 2 | 3 | 4;
  checks: { length: boolean; letters: boolean; digits: boolean; mixedCase: boolean; symbols: boolean; long: boolean };
  /** Meets the minimum rules (what the server enforces). */
  valid: boolean;
}

/** A hint for the user while typing. The server rule is passwordField; this only guides. */
export function passwordStrength(password: string): PasswordStrength {
  const checks = {
    length: password.length >= PASSWORD_MIN,
    letters: /\p{L}/u.test(password),
    digits: /\d/.test(password),
    mixedCase: /[a-z]/.test(password) && /[A-Z]/.test(password),
    symbols: /[^\p{L}\d]/u.test(password),
    long: password.length >= 12,
  };
  const valid = checks.length && checks.letters && checks.digits && password.length <= PASSWORD_MAX;
  if (password.length === 0) return { score: 0, checks, valid };
  if (!valid) return { score: 1, checks, valid };
  // Very common patterns are weak even when they pass the rule.
  const common = /^(password|passw0rd|qwerty|abc|12345678|11111111)/i.test(password) || /^(.)\1+$/.test(password);
  if (common) return { score: 1, checks, valid };
  const extras = [checks.mixedCase, checks.symbols, checks.long].filter(Boolean).length;
  const score = extras >= 2 ? 4 : extras === 1 ? 3 : 2;
  return { score, checks, valid };
}

/** Rate-limit key part for an email: hashed so the limiter table never stores addresses. */
export function emailKey(email: string): string {
  // FNV-1a 64-bit (deterministic, no crypto import so it also runs in tests and edge code).
  let h = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(email.trim().toLowerCase())) {
    h ^= BigInt(byte);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/** Words accepted to confirm account deletion (either language). */
export const DELETE_ACCOUNT_WORDS = ["حذف", "delete"] as const;

export function isDeleteWord(value: string): boolean {
  const v = value.trim().toLowerCase();
  return (DELETE_ACCOUNT_WORDS as readonly string[]).includes(v);
}

export const deleteAccountSchema = z.object({
  confirmation: z.string().trim().min(1, "requiredField").refine(isDeleteWord, "confirmationMismatch"),
  password: z.string().max(PASSWORD_MAX * 4).optional().nullable(),
  deleteBusinesses: z.preprocess((v) => v === true || v === "on" || v === "true", z.boolean()),
});
