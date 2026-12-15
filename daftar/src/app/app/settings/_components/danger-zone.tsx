"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input } from "@/components/ui/input";
import { deleteAccountSchema, isDeleteWord } from "@/lib/validation/auth";
import { PasswordInput } from "@/app/(auth)/_components/password-input";
import { deleteAccountAction, deleteBusinessAction } from "../actions";
import { useFlowForm } from "./use-flow-form";

function Facts({ deleted, kept }: { deleted: string; kept: string }) {
  return (
    <ul className="flex flex-col gap-2 text-sm">
      <li className="rounded-md bg-danger-soft px-3 py-2 text-danger-text">{deleted}</li>
      <li className="rounded-md bg-surface-2 px-3 py-2 text-muted">{kept}</li>
    </ul>
  );
}

/* Delete business (owner only) -------------------------------------------------------------------- */

export function DeleteBusinessCard({ name, slug }: { name: string; slug: string }) {
  const t = useTranslations("settings.danger.business");
  const tcommon = useTranslations("common");
  const router = useRouter();
  const f = useFlowForm("delbiz");
  const [confirmation, setConfirmation] = useState("");
  const [open, setOpen] = useState(false);
  const matches = confirmation.trim().toLowerCase() === slug;

  const onConfirm = () =>
    f.run(
      () => deleteBusinessAction({ confirmation }),
      (data) => {
        setOpen(false);
        toast.success(t("done"));
        router.replace(data.redirectTo);
        router.refresh();
      },
    );

  return (
    <Card className="border-danger/40">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!matches) return f.setErrors({ confirmation: "confirmationMismatch" });
          setOpen(true);
        }}
        noValidate
      >
        <CardHeader>
          <div>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription className="mt-1">{t("description", { name })}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Facts deleted={t("deleted")} kept={t("kept")} />
          <Field
            label={t.rich("confirmLabel", {
              slug,
              code: (chunks) => (
                <code dir="ltr" className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-sm">
                  {chunks}
                </code>
              ),
            })}
            htmlFor={f.id("confirmation")}
            error={f.err("confirmation")}
          >
            <Input
              id={f.id("confirmation")}
              value={confirmation}
              onChange={(e) => {
                setConfirmation(e.target.value);
                f.clear("confirmation");
              }}
              dir="ltr"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              className="num sm:max-w-72"
              aria-invalid={Boolean(f.errors.confirmation)}
              aria-describedby={f.describedBy("confirmation")}
            />
          </Field>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" variant="destructive" disabled={!matches}>
            <Trash2 aria-hidden />
            {t("button")}
          </Button>
        </CardFooter>
      </form>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("dialogTitle", { name })}
        description={t("dialogBody")}
        confirmLabel={t("button")}
        cancelLabel={tcommon("cancel")}
        destructive
        loading={f.pending}
        onConfirm={onConfirm}
      />
    </Card>
  );
}

/* Delete account ---------------------------------------------------------------------------------- */

export function DeleteAccountCard({
  word,
  email,
  hasPassword,
  owned,
  otherMemberships,
}: {
  word: string;
  email: string;
  hasPassword: boolean;
  owned: { id: string; name: string; members: number }[];
  otherMemberships: number;
}) {
  const t = useTranslations("settings.danger.account");
  const tcommon = useTranslations("common");
  const f = useFlowForm("delacc");
  const [values, setValues] = useState({ confirmation: "", password: "", deleteBusinesses: false });
  const [open, setOpen] = useState(false);
  const ready = isDeleteWord(values.confirmation) && (!hasPassword || values.password.length > 0) && (owned.length === 0 || values.deleteBusinesses);

  const set = <K extends keyof typeof values>(key: K, value: (typeof values)[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    f.clear(key);
  };

  const raw = () => ({ confirmation: values.confirmation, password: hasPassword ? values.password : null, deleteBusinesses: values.deleteBusinesses });

  const onConfirm = () =>
    f.run(
      () => deleteAccountAction(raw()),
      (data) => {
        // The session is gone: load the next page from scratch.
        window.location.assign(data.redirectTo);
      },
    );

  return (
    <Card className="border-danger/40">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!f.check(deleteAccountSchema, raw())) return;
          if (ready) setOpen(true);
        }}
        noValidate
      >
        <CardHeader>
          <div>
            <CardTitle>{t("title")}</CardTitle>
            <CardDescription className="mt-1">{t("description")}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Facts deleted={t("deleted")} kept={t("kept")} />
          {owned.length > 0 ? (
            <div className="flex flex-col gap-3 rounded-md border border-warning/40 bg-warning-soft/50 p-3 text-sm">
              <p className="font-medium">{t("owns", { count: owned.length })}</p>
              <ul className="flex flex-col gap-1 ps-4">
                {owned.map((b) => (
                  <li key={b.id} className="list-disc">
                    {b.name} <span className="text-muted">({t("members", { count: Math.max(b.members - 1, 0) })})</span>
                  </li>
                ))}
              </ul>
              <p className="text-muted">{t("ownsHint")}</p>
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <Checkbox
                  id={f.id("deleteBusinesses")}
                  checked={values.deleteBusinesses}
                  onChange={(e) => set("deleteBusinesses", e.target.checked)}
                  className="size-6 shrink-0"
                />
                <span className="font-medium">{t("deleteBusinesses")}</span>
              </label>
            </div>
          ) : null}
          {otherMemberships > 0 ? <p className="text-sm text-muted">{t("otherTeams", { count: otherMemberships })}</p> : null}
          {/* Lets password managers know which account the password belongs to. */}
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t.rich("word", {
                word,
                code: (chunks) => (
                  <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-sm">{chunks}</code>
                ),
              })}
              htmlFor={f.id("confirmation")}
              error={f.err("confirmation")}
            >
              <Input
                id={f.id("confirmation")}
                value={values.confirmation}
                onChange={(e) => set("confirmation", e.target.value)}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={Boolean(f.errors.confirmation)}
                aria-describedby={f.describedBy("confirmation")}
              />
            </Field>
            {hasPassword ? (
              <Field label={t("password")} htmlFor={f.id("password")} error={f.err("password")}>
                <PasswordInput
                  id={f.id("password")}
                  autoComplete="current-password"
                  value={values.password}
                  onChange={(e) => set("password", e.target.value)}
                  aria-invalid={Boolean(f.errors.password)}
                  aria-describedby={f.describedBy("password")}
                />
              </Field>
            ) : (
              <p className="self-end text-xs text-muted">{t("socialHint")}</p>
            )}
          </div>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" variant="destructive" disabled={!ready}>
            <Trash2 aria-hidden />
            {t("button")}
          </Button>
        </CardFooter>
      </form>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("dialogTitle")}
        description={t("dialogBody")}
        confirmLabel={t("button")}
        cancelLabel={tcommon("cancel")}
        destructive
        loading={f.pending}
        onConfirm={onConfirm}
      />
    </Card>
  );
}
