import { describe, expect, it } from "vitest";
import {
  changePasswordSchema,
  deleteAccountSchema,
  emailKey,
  isDeleteWord,
  isRecentRecoveryAuth,
  loginSchema,
  mfaCodeSchema,
  passwordStrength,
  registerSchema,
  resetPasswordSchema,
  safeNext,
} from "@/lib/validation/auth";

const issues = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  Object.fromEntries((r.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));

describe("safeNext", () => {
  it("keeps same-origin relative paths", () => {
    expect(safeNext("/app/orders?status=new")).toBe("/app/orders?status=new");
    expect(safeNext("/onboarding?demo=1")).toBe("/onboarding?demo=1");
    expect(safeNext("/app/orders#top")).toBe("/app/orders#top");
  });

  it("falls back for anything that could leave the site", () => {
    for (const bad of [
      "https://evil.example/app",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "/app\\..\\evil",
      "javascript:alert(1)",
      "app/dashboard",
      "/app\u0000",
      "",
      " ",
      null,
      undefined,
      42,
      `/${"a".repeat(600)}`,
    ]) {
      expect(safeNext(bad), String(bad)).toBe("/app/dashboard");
    }
  });

  it("never sends users back into the auth callbacks", () => {
    expect(safeNext("/auth/callback?code=x")).toBe("/app/dashboard");
    expect(safeNext("/auth/confirm")).toBe("/app/dashboard");
  });

  it("uses the given fallback", () => {
    expect(safeNext("https://x.y", "/onboarding")).toBe("/onboarding");
  });
});

describe("auth schemas", () => {
  it("normalises the email and requires a password on login", () => {
    const r = loginSchema.safeParse({ email: "  Sara@Example.COM ", password: "x" });
    expect(r.success).toBe(true);
    expect(r.data?.email).toBe("sara@example.com");
    expect(issues(loginSchema.safeParse({ email: "nope", password: "" }))).toMatchObject({ email: "invalidEmail", password: "requiredField" });
  });

  it("checks password rules and terms on register", () => {
    const base = { fullName: "Sara", email: "sara@example.com", password: "abcdefg1", acceptTerms: true };
    expect(registerSchema.safeParse(base).success).toBe(true);
    expect(issues(registerSchema.safeParse({ ...base, password: "short1" }))).toMatchObject({ password: "passwordTooShort" });
    expect(issues(registerSchema.safeParse({ ...base, password: "onlyletters" }))).toMatchObject({ password: "passwordLettersDigits" });
    expect(issues(registerSchema.safeParse({ ...base, password: "a1".repeat(40) }))).toMatchObject({ password: "passwordTooLong" });
    expect(issues(registerSchema.safeParse({ ...base, acceptTerms: false }))).toMatchObject({ acceptTerms: "acceptTerms" });
    expect(issues(registerSchema.safeParse({ ...base, fullName: " " }))).toMatchObject({ fullName: "requiredField" });
  });

  it("requires matching passwords on reset and change", () => {
    expect(issues(resetPasswordSchema.safeParse({ password: "abcdefg1", confirm: "abcdefg2" }))).toMatchObject({ confirm: "passwordMismatch" });
    expect(resetPasswordSchema.safeParse({ password: "abcdefg1", confirm: "abcdefg1" }).success).toBe(true);
    expect(issues(changePasswordSchema.safeParse({ currentPassword: "abcdefg1", password: "abcdefg1", confirm: "abcdefg1" }))).toMatchObject({
      password: "samePassword",
    });
    expect(changePasswordSchema.safeParse({ currentPassword: "old-pass1", password: "abcdefg1", confirm: "abcdefg1" }).success).toBe(true);
  });

  it("accepts only 6-digit codes, also typed with Arabic digits or spaces", () => {
    expect(mfaCodeSchema.safeParse({ code: "123456" }).success).toBe(true);
    expect(mfaCodeSchema.safeParse({ code: "123 456" }).data?.code).toBe("123456");
    expect(mfaCodeSchema.safeParse({ code: "١٢٣٤٥٦" }).data?.code).toBe("123456");
    expect(issues(mfaCodeSchema.safeParse({ code: "12345" }))).toMatchObject({ code: "mfaCode" });
  });
});

describe("passwordStrength", () => {
  it("scores from empty to strong", () => {
    expect(passwordStrength("").score).toBe(0);
    expect(passwordStrength("abc").valid).toBe(false);
    const ok = passwordStrength("abcdefg1");
    expect(ok.valid).toBe(true);
    expect(ok.checks).toMatchObject({ length: true, letters: true, digits: true });
    expect(passwordStrength("Correct-Horse-Battery-9").score).toBe(4);
    expect(passwordStrength("Correct-Horse-Battery-9").score).toBeGreaterThan(ok.score);
  });
});

describe("emailKey", () => {
  it("is stable, case-insensitive and does not contain the address", () => {
    expect(emailKey("Sara@Example.com")).toBe(emailKey("sara@example.com"));
    expect(emailKey("a@example.com")).not.toBe(emailKey("b@example.com"));
    expect(emailKey("sara@example.com")).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("account deletion", () => {
  it("accepts the confirmation word in either language", () => {
    expect(isDeleteWord("حذف")).toBe(true);
    expect(isDeleteWord(" DELETE ")).toBe(true);
    expect(isDeleteWord("delete me")).toBe(false);
    expect(issues(deleteAccountSchema.safeParse({ confirmation: "yes", deleteBusinesses: false }))).toMatchObject({ confirmation: "confirmationMismatch" });
    expect(deleteAccountSchema.safeParse({ confirmation: "delete", password: "x", deleteBusinesses: "on" }).data?.deleteBusinesses).toBe(true);
  });
});

describe("isRecentRecoveryAuth (password reset without the current password)", () => {
  const now = 1_800_000_000;
  it("accepts a session opened from the recovery email within the hour", () => {
    expect(isRecentRecoveryAuth([{ method: "otp", timestamp: now - 120 }], now)).toBe(true);
    expect(isRecentRecoveryAuth([{ method: "recovery", timestamp: now - 3500 }], now)).toBe(true);
    // After the second factor the recovery entry is still there.
    expect(isRecentRecoveryAuth([{ method: "totp", timestamp: now - 10 }, { method: "otp", timestamp: now - 60 }], now)).toBe(true);
  });
  it("refuses ordinary sign-in sessions, old links and malformed claims", () => {
    expect(isRecentRecoveryAuth([{ method: "password", timestamp: now - 10 }], now)).toBe(false);
    expect(isRecentRecoveryAuth([{ method: "oauth", timestamp: now - 10 }], now)).toBe(false);
    expect(isRecentRecoveryAuth([{ method: "otp", timestamp: now - 3700 }], now)).toBe(false);
    expect(isRecentRecoveryAuth([{ method: "otp", timestamp: "x" }], now)).toBe(false);
    expect(isRecentRecoveryAuth(undefined, now)).toBe(false);
    expect(isRecentRecoveryAuth("otp", now)).toBe(false);
    expect(isRecentRecoveryAuth([null], now)).toBe(false);
  });
});
