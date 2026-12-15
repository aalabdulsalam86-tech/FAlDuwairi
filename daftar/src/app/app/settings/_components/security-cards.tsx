"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { normalizeDigits } from "@/lib/money";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, LogOut, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { changePasswordSchema, mfaCodeSchema } from "@/lib/validation/auth";
import { signOutAction } from "@/app/actions/session";
import { PasswordInput, PasswordStrengthMeter } from "@/app/(auth)/_components/password-input";
import { cancelMfaAction, changePasswordAction, confirmMfaAction, removeMfaAction, startMfaAction } from "../actions";
import { useFlowForm } from "./use-flow-form";

/* Password ---------------------------------------------------------------------------------------- */

export function ChangePasswordCard({ hasPassword, email }: { hasPassword: boolean; email: string }) {
  const t = useTranslations("settings.security.password");
  const f = useFlowForm("pw");
  const [values, setValues] = useState({ currentPassword: "", password: "", confirm: "" });
  const [formKey, setFormKey] = useState(0);

  const set = (key: keyof typeof values, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    f.clear(key);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.check(changePasswordSchema, values)) return;
    f.run(
      () => changePasswordAction(values),
      () => {
        toast.success(t("saved"));
        setValues({ currentPassword: "", password: "", confirm: "" });
        setFormKey((k) => k + 1);
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription className="mt-1">{hasPassword ? t("description") : t("social")}</CardDescription>
        </div>
      </CardHeader>
      {hasPassword ? (
        <form key={formKey} onSubmit={onSubmit} noValidate>
          {/* Lets password managers pair the new password with the account. */}
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label={t("current")} htmlFor={f.id("currentPassword")} error={f.err("currentPassword")} className="sm:col-span-2">
              <PasswordInput
                id={f.id("currentPassword")}
                autoComplete="current-password"
                value={values.currentPassword}
                onChange={(e) => set("currentPassword", e.target.value)}
                aria-invalid={Boolean(f.errors.currentPassword)}
                aria-describedby={f.describedBy("currentPassword")}
              />
            </Field>
            <Field label={t("new")} htmlFor={f.id("password")} error={f.err("password")}>
              <PasswordInput
                id={f.id("password")}
                autoComplete="new-password"
                value={values.password}
                onChange={(e) => set("password", e.target.value)}
                aria-invalid={Boolean(f.errors.password)}
                aria-describedby={[f.describedBy("password"), `${f.id("password")}-strength`].filter(Boolean).join(" ")}
              />
            </Field>
            <Field label={t("confirm")} htmlFor={f.id("confirm")} error={f.err("confirm")}>
              <PasswordInput
                id={f.id("confirm")}
                autoComplete="new-password"
                value={values.confirm}
                onChange={(e) => set("confirm", e.target.value)}
                aria-invalid={Boolean(f.errors.confirm)}
                aria-describedby={f.describedBy("confirm")}
              />
            </Field>
            <div className="sm:col-span-2">
              <PasswordStrengthMeter id={`${f.id("password")}-strength`} password={values.password} />
            </div>
          </CardContent>
          <CardFooter className="justify-end">
            <Button type="submit" loading={f.pending}>
              {t("submit")}
            </Button>
          </CardFooter>
        </form>
      ) : null}
    </Card>
  );
}

/* Two-step verification --------------------------------------------------------------------------- */

export function MfaCard({ enabled, factors }: { enabled: boolean; factors: { id: string; name: string | null; createdAt: string }[] }) {
  const t = useTranslations("settings.security.mfa");
  const tcommon = useTranslations("common");
  const format = useFormatter();
  const router = useRouter();
  const f = useFlowForm("mfa");
  const [enrol, setEnrol] = useState<{ factorId: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [removeId, setRemoveId] = useState<string | null>(null);

  const start = () =>
    f.run(
      () => startMfaAction(),
      (data) => {
        setEnrol(data);
        setCode("");
        requestAnimationFrame(() => document.getElementById(f.id("code"))?.focus());
      },
    );

  const cancel = () => {
    if (!enrol) return;
    const id = enrol.factorId;
    setEnrol(null);
    f.setErrors({});
    void cancelMfaAction(id);
  };

  const verify = (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrol) return;
    const raw = { code };
    if (!f.check(mfaCodeSchema, raw)) return;
    f.run(
      () => confirmMfaAction(enrol.factorId, raw),
      () => {
        setEnrol(null);
        toast.success(t("enabled"));
        router.refresh();
      },
    );
  };

  const remove = () => {
    if (!removeId) return;
    f.run(
      () => removeMfaAction(removeId),
      () => {
        setRemoveId(null);
        toast.success(t("removed"));
        router.refresh();
      },
    );
  };

  const copySecret = async () => {
    if (!enrol) return;
    try {
      await navigator.clipboard.writeText(enrol.secret);
      toast.success(t("copied"));
    } catch {
      // Clipboard blocked: the key stays visible and selectable.
    }
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            {t("title")}
            <Badge tone={enabled ? "success" : "neutral"}>{enabled ? t("on") : t("off")}</Badge>
          </CardTitle>
          <CardDescription className="mt-1">{t("description")}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {enabled ? (
          <ul className="flex flex-col gap-2">
            {factors.map((factor) => (
              <li key={factor.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3">
                <span className="flex items-center gap-2 text-sm">
                  <ShieldCheck className="size-5 text-success" aria-hidden />
                  <span>
                    <span className="block font-medium">{t("enabled")}</span>
                    <span className="num block text-xs text-muted">
                      {t("addedOn", { date: format.dateTime(new Date(factor.createdAt), { dateStyle: "medium" }) })}
                    </span>
                  </span>
                </span>
                <Button type="button" variant="destructive-outline" size="sm" onClick={() => setRemoveId(factor.id)}>
                  {t("remove")}
                </Button>
              </li>
            ))}
          </ul>
        ) : enrol ? (
          <form onSubmit={verify} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">{t("scan")}</p>
              {/* eslint-disable-next-line @next/next/no-img-element -- QR made on our server as an SVG data URL */}
              <img src={enrol.qr} alt={t("qrAlt")} width={176} height={176} className="size-44 rounded-md border border-border bg-white p-2" />
              <p className="text-xs text-muted">{t("manual")}</p>
              <div className="flex flex-wrap items-center gap-2">
                <code dir="ltr" className="select-all break-all rounded bg-surface-2 px-2 py-1 font-mono text-sm">
                  {enrol.secret.replace(/(.{4})/g, "$1 ").trim()}
                </code>
                <Button type="button" variant="ghost" size="sm" onClick={copySecret}>
                  <Copy aria-hidden />
                  {t("copy")}
                </Button>
              </div>
            </div>
            <Field label={t("code")} htmlFor={f.id("code")} error={f.err("code")}>
              <Input
                id={f.id("code")}
                value={code}
                onChange={(e) => {
                  setCode(normalizeDigits(e.target.value).replace(/\D/g, "").slice(0, 6));
                  f.clear("code");
                }}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={6}
                dir="ltr"
                className="num max-w-40 text-center text-lg tracking-[0.4em]"
                aria-invalid={Boolean(f.errors.code)}
                aria-describedby={f.describedBy("code")}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" loading={f.pending} disabled={code.length !== 6}>
                {t("verify")}
              </Button>
              <Button type="button" variant="ghost" onClick={cancel} disabled={f.pending}>
                {t("cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <Button type="button" className="self-start" loading={f.pending} onClick={start}>
            <ShieldCheck aria-hidden />
            {t("enable")}
          </Button>
        )}
      </CardContent>
      <ConfirmDialog
        open={removeId !== null}
        onOpenChange={(open) => !open && setRemoveId(null)}
        title={t("removeTitle")}
        description={t("removeBody")}
        confirmLabel={t("remove")}
        cancelLabel={tcommon("cancel")}
        destructive
        loading={f.pending}
        onConfirm={remove}
      />
    </Card>
  );
}

/* Sessions ---------------------------------------------------------------------------------------- */

export function SessionsCard() {
  const t = useTranslations("settings.security.sessions");
  const tcommon = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription className="mt-1">{t("description")}</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          <LogOut className="rtl:-scale-x-100" aria-hidden />
          {t("signOutAll")}
        </Button>
      </CardContent>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("confirmTitle")}
        description={t("confirmBody")}
        confirmLabel={t("confirm")}
        cancelLabel={tcommon("cancel")}
        destructive
        loading={pending}
        onConfirm={() => start(() => signOutAction("global"))}
      />
    </Card>
  );
}
