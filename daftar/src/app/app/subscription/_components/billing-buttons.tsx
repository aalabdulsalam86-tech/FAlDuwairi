"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button, type ButtonProps } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { Money } from "@/components/app/money";
import {
  cancelScheduledChangeAction,
  cancelSubscriptionAction,
  previewCheckoutAction,
  resumeSubscriptionAction,
  scheduleChangeAction,
  startCheckoutAction,
} from "../actions";

type Interval = "month" | "year";
type Failure = { ok: false; error: string; details?: Record<string, unknown>; fieldErrors?: Record<string, string> };

interface Quote {
  amountMinor: number;
  discountMinor: number;
  totalMinor: number;
  currency: string;
  coupon: { code: string; automatic: boolean } | null;
  couponProblem: string | null;
}

function useFailureText() {
  const t = useTranslations("subscription");
  const te = useTranslations("errors");
  return (res: Failure) => {
    const reason = typeof res.details?.reason === "string" ? `errors.${res.details.reason}` : null;
    if (reason && t.has(reason as never)) return t(reason as never);
    return te.has(res.error as never) ? te(res.error as never) : te("unknown");
  };
}

/** Opens the checkout summary (with coupon field) and sends the owner to the provider's hosted page. */
export function CheckoutButton({
  planId,
  planName,
  interval,
  label,
  notes,
  variant = "primary",
  className,
}: {
  planId: string;
  planName: string;
  interval: Interval;
  label: string;
  notes?: string[];
  variant?: ButtonProps["variant"];
  className?: string;
}) {
  const t = useTranslations("subscription");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale();
  const failureText = useFailureText();
  const [open, setOpen] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [code, setCode] = useState("");
  const [applied, setApplied] = useState<string | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [loading, startLoading] = useTransition();
  const [paying, startPaying] = useTransition();

  const load = (couponCode: string | null) =>
    startLoading(async () => {
      setCouponError(null);
      try {
        const res = await previewCheckoutAction({ planId, interval, couponCode });
        if (!res.ok) {
          if (res.fieldErrors?.couponCode) setCouponError(t.has(res.fieldErrors.couponCode as never) ? t(res.fieldErrors.couponCode as never) : te("validation"));
          else toast.error(failureText(res));
          return;
        }
        if (couponCode && res.data.couponProblem) {
          setCouponError(t(`coupon.${res.data.couponProblem}` as never));
          return;
        }
        setQuote(res.data);
        setApplied(couponCode);
      } catch {
        toast.error(te("network"));
      }
    });

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setKey(crypto.randomUUID());
      setQuote(null);
      setCode("");
      setApplied(null);
      setCouponError(null);
      load(null);
    }
  };

  const pay = () =>
    startPaying(async () => {
      try {
        const res = await startCheckoutAction({ planId, interval, couponCode: applied, idempotencyKey: key });
        if (!res.ok) {
          if (res.fieldErrors?.couponCode) {
            setCouponError(t.has(res.fieldErrors.couponCode as never) ? t(res.fieldErrors.couponCode as never) : te("validation"));
            return;
          }
          toast.error(failureText(res));
          return;
        }
        window.location.assign(res.data.checkoutUrl);
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <>
      <Button variant={variant} className={className} onClick={() => onOpenChange(true)}>
        {label}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          title={t("checkout.title", { plan: planName })}
          description={t(`interval.${interval}`)}
          closeLabel={tc("close")}
        >
          <div className="flex flex-col gap-4">
            <dl className="flex flex-col gap-2 rounded-lg bg-surface-2 p-3 text-sm" aria-busy={loading}>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">{t("checkout.subtotal")}</dt>
                <dd>{quote ? <Money minor={quote.amountMinor} currency={quote.currency} locale={locale} /> : "…"}</dd>
              </div>
              {quote && quote.discountMinor > 0 ? (
                <div className="flex justify-between gap-3 text-success">
                  <dt>
                    {quote.coupon?.automatic ? t("checkout.couponAuto", { code: quote.coupon.code }) : t("checkout.discount", { code: quote.coupon?.code ?? "" })}
                  </dt>
                  <dd>
                    <Money minor={-quote.discountMinor} currency={quote.currency} locale={locale} />
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-3 border-t border-border pt-2 text-base font-semibold">
                <dt>{t("checkout.total")}</dt>
                <dd>{quote ? <Money minor={quote.totalMinor} currency={quote.currency} locale={locale} /> : "…"}</dd>
              </div>
            </dl>

            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                load(code.trim() ? code.trim().toUpperCase() : null);
              }}
            >
              <Field label={t("checkout.coupon")} htmlFor={`coupon-${planId}-${interval}`} error={couponError} optional={tc("optional")} className="flex-1">
                <Input
                  id={`coupon-${planId}-${interval}`}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  dir="ltr"
                  autoCapitalize="characters"
                  autoComplete="off"
                  maxLength={32}
                  className="num uppercase"
                  aria-invalid={couponError ? true : undefined}
                  aria-describedby={couponError ? `coupon-${planId}-${interval}-desc` : undefined}
                />
              </Field>
              <Button type="submit" variant="outline" loading={loading} disabled={!code.trim()} className={couponError ? "mb-7" : undefined}>
                {t("checkout.apply")}
              </Button>
            </form>
            {applied && quote?.coupon && !quote.coupon.automatic ? (
              <p className="text-sm text-success" role="status">
                {t("checkout.couponApplied", { code: quote.coupon.code })}
              </p>
            ) : null}

            <ul className="flex list-disc flex-col gap-1 ps-5 text-xs text-muted">
              <li>{t("checkout.secureNote")}</li>
              {(notes ?? []).map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
            <Button size="lg" onClick={pay} loading={paying} disabled={!quote || loading}>
              {t("checkout.continue")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Downgrade / switch at period end, or Free (= cancel at period end). Explains what changes first. */
export function ScheduleButton({
  planId,
  interval,
  label,
  title,
  description,
  details,
  variant = "outline",
  className,
}: {
  planId: string;
  interval: Interval;
  label: string;
  title: string;
  description: string;
  details?: React.ReactNode;
  variant?: ButtonProps["variant"];
  className?: string;
}) {
  const t = useTranslations("subscription");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const failureText = useFailureText();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  return (
    <>
      <Button variant={variant} className={className} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={title}
        description={description}
        confirmLabel={t("downgrade.confirm")}
        cancelLabel={tc("cancel")}
        loading={pending}
        onConfirm={() =>
          start(async () => {
            try {
              const res = await scheduleChangeAction({ planId, interval });
              if (!res.ok) {
                toast.error(failureText(res));
                return;
              }
              toast.success(t("downgrade.done"));
              setOpen(false);
              router.refresh();
            } catch {
              toast.error(te("network"));
            }
          })
        }
      >
        {details}
      </ConfirmDialog>
    </>
  );
}

const SIMPLE_ACTIONS = {
  cancel: cancelSubscriptionAction,
  resume: resumeSubscriptionAction,
  unschedule: cancelScheduledChangeAction,
} as const;

/** Cancel at period end, resume, or drop a scheduled change. */
export function SubscriptionActionButton({
  action,
  label,
  confirmTitle,
  confirmBody,
  doneMessage,
  variant = "outline",
  destructive,
}: {
  action: keyof typeof SIMPLE_ACTIONS;
  label: string;
  confirmTitle?: string;
  confirmBody?: string;
  doneMessage: string;
  variant?: ButtonProps["variant"];
  destructive?: boolean;
}) {
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const failureText = useFailureText();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      try {
        const res = await SIMPLE_ACTIONS[action]();
        if (!res.ok) {
          toast.error(failureText(res));
          return;
        }
        toast.success(doneMessage);
        setOpen(false);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  if (!confirmTitle) {
    return (
      <Button variant={variant} onClick={run} loading={pending}>
        {label}
      </Button>
    );
  }
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={confirmTitle}
        description={confirmBody}
        confirmLabel={label}
        cancelLabel={tc("cancel")}
        destructive={destructive}
        loading={pending}
        onConfirm={run}
      />
    </>
  );
}
