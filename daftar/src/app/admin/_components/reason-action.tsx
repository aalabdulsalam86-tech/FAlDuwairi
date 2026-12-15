"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { compPlanAction, disableUserAction, extendTrialAction, suspendBusinessAction } from "../actions";
import { useAdminErrors } from "./use-admin-errors";

type Kind = "suspend" | "unsuspend" | "disableUser" | "enableUser" | "extendTrial" | "comp";

/** An admin change that needs a written reason (stored in the audit log), plus days/plan where relevant. */
export function ReasonAction({
  kind,
  targetId,
  label,
  title,
  description,
  variant = "outline",
  plans,
}: {
  kind: Kind;
  targetId: string;
  label: string;
  title: string;
  description?: string;
  variant?: ButtonProps["variant"];
  plans?: { id: string; name: string }[];
}) {
  const t = useTranslations("admin.form");
  const tc = useTranslations("common");
  const errors = useAdminErrors();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState(kind === "comp" ? "30" : "7");
  const [planId, setPlanId] = useState(plans?.[0]?.id ?? "business");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const needsDays = kind === "extendTrial" || kind === "comp";
  const id = `${kind}-${targetId}`;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setFieldErrors({});
      try {
        const res =
          kind === "suspend" || kind === "unsuspend"
            ? await suspendBusinessAction({ businessId: targetId, suspend: kind === "suspend", reason })
            : kind === "disableUser" || kind === "enableUser"
              ? await disableUserAction({ userId: targetId, disable: kind === "disableUser", reason })
              : kind === "extendTrial"
                ? await extendTrialAction({ subscriptionId: targetId, days, reason })
                : await compPlanAction({ ownerId: targetId, planId, days, reason });
        if (!res.ok) {
          if (res.fieldErrors) setFieldErrors(res.fieldErrors);
          toast.error(errors.failure(res));
          return;
        }
        toast.success(t("done"));
        setOpen(false);
        setReason("");
        router.refresh();
      } catch {
        toast.error(errors.network());
      }
    });
  };

  return (
    <>
      <Button size="sm" variant={variant} onClick={() => setOpen(true)} className="min-h-11 sm:min-h-9">
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={title} description={description} closeLabel={tc("close")}>
          <form onSubmit={submit} className="flex flex-col gap-3">
            {kind === "comp" && plans ? (
              <Field label={t("plan")} htmlFor={`${id}-plan`}>
                <NativeSelect id={`${id}-plan`} value={planId} onChange={(e) => setPlanId(e.target.value)}>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
            {needsDays ? (
              <Field label={t("days")} htmlFor={`${id}-days`} error={errors.field(fieldErrors.days)}>
                <Input
                  id={`${id}-days`}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                  inputMode="numeric"
                  dir="ltr"
                  className="num max-w-32"
                  aria-invalid={fieldErrors.days ? true : undefined}
                  aria-describedby={fieldErrors.days ? `${id}-days-desc` : undefined}
                />
              </Field>
            ) : null}
            <Field label={t("reason")} htmlFor={`${id}-reason`} error={errors.field(fieldErrors.reason)} hint={t("reasonHint")}>
              <Textarea
                id={`${id}-reason`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                dir="auto"
                aria-invalid={fieldErrors.reason ? true : undefined}
                aria-describedby={`${id}-reason-desc`}
              />
            </Field>
            <Button type="submit" loading={pending} variant={kind === "suspend" || kind === "disableUser" ? "destructive" : "primary"}>
              {label}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
