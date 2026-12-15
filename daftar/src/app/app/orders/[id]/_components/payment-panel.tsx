"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Undo2, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/app/money-input";
import { Money } from "@/components/app/money";
import { Badge } from "@/components/ui/badge";
import { PAYMENT_METHODS, REFUND_REASONS } from "@/lib/finance";
import { toDecimalString } from "@/lib/money";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { recordPaymentAction, voidPaymentAction } from "../../actions";
import type { OrderDetail } from "@/server/services/orders";

type Mode = "payment" | "refund";

export function PaymentPanel({
  order,
  currency,
  timezone,
  canWrite,
}: {
  order: Pick<OrderDetail, "id" | "status" | "payments" | "outstandingMinor" | "paidMinor" | "refundedMinor">;
  currency: string;
  timezone: string;
  canWrite: boolean;
}) {
  const t = useTranslations("orders.payments");
  const ts = useTranslations("statuses");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const [voiding, setVoiding] = useState<string | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({ amount: "", method: "cash", refundReason: "", reference: "", note: "", key: "" });

  const collected = order.paidMinor - order.refundedMinor;
  const open = (m: Mode) => {
    setErrors({});
    const suggested = m === "payment" ? Math.max(0, order.outstandingMinor) : Math.max(0, -order.outstandingMinor);
    setForm({
      amount: suggested > 0 ? toDecimalString(suggested, currency) : "",
      method: "cash",
      refundReason: m === "refund" && order.outstandingMinor < 0 ? "overpayment" : "",
      reference: "",
      note: "",
      key: crypto.randomUUID(),
    });
    setMode(m);
  };

  const submit = () =>
    start(async () => {
      setErrors({});
      try {
        const res = await recordPaymentAction({
          orderId: order.id,
          kind: mode,
          amount: form.amount,
          method: form.method,
          refundReason: mode === "refund" ? form.refundReason || null : null,
          reference: form.reference,
          note: form.note,
          idempotencyKey: form.key,
        });
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(te(res.error));
          return;
        }
        toast.success(mode === "refund" ? t("refundRecorded") : t("paymentRecorded"));
        setMode(null);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const err = (k: string) => (errors[k] ? (te.has(errors[k] as never) ? te(errors[k] as never) : te("validation")) : null);
  const canPay = canWrite && order.status !== "draft";

  return (
    <div>
      {order.payments.length === 0 ? (
        <p className="text-sm text-muted">{t("none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {order.payments.map((p) => (
            <li key={p.id} className={cn("flex items-start gap-3 py-2.5", p.status === "voided" && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {p.kind === "refund" ? t("refund") : p.isDeposit ? t("deposit") : t("payment")}
                  <span className="text-muted">· {ts(`method.${p.method}` as never)}</span>
                  {p.refundReason ? <Badge tone="neutral">{ts(`refundReason.${p.refundReason}` as never)}</Badge> : null}
                  {p.status === "voided" ? <Badge tone="danger">{t("voided")}</Badge> : null}
                </p>
                <p className="text-xs text-muted">
                  {formatDateTime(p.paidAt, locale, timezone)}
                  {p.recordedByName ? ` · ${p.recordedByName}` : ""}
                  {p.reference ? ` · ${p.reference}` : ""}
                </p>
                {p.voidReason ? <p className="text-xs text-muted">{t("voidReasonLabel", { reason: p.voidReason })}</p> : null}
              </div>
              <Money
                minor={p.kind === "refund" ? -p.amountMinor : p.amountMinor}
                currency={currency}
                locale={locale}
                className={cn("text-sm font-semibold", p.status === "voided" && "line-through")}
              />
              {canWrite && p.status === "succeeded" ? (
                <Button variant="ghost" size="icon-sm" aria-label={t("void")} onClick={() => setVoiding(p.id)}>
                  <Ban />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canPay ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => open("payment")}>
            <Plus />
            {t("record")}
          </Button>
          {collected > 0 ? (
            <Button size="sm" variant="outline" onClick={() => open("refund")}>
              <Undo2 />
              {t("recordRefund")}
            </Button>
          ) : null}
        </div>
      ) : null}

      <Dialog open={mode !== null} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent title={mode === "refund" ? t("recordRefund") : t("record")} description={mode === "refund" ? t("refundHint") : undefined} closeLabel={tc("close")}>
          <div className="flex flex-col gap-3">
            <Field label={tc("amount")} htmlFor="pay-amount" error={err("amount")}>
              <MoneyInput id="pay-amount" currency={currency} locale={locale} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} autoFocus />
            </Field>
            <Field label={t("method")} htmlFor="pay-method">
              <NativeSelect id="pay-method" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {ts(`method.${m}`)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {mode === "refund" ? (
              <Field label={t("refundReason")} htmlFor="pay-reason" error={err("refundReason")} hint={t("refundReasonHint")}>
                <NativeSelect id="pay-reason" value={form.refundReason} onChange={(e) => setForm({ ...form, refundReason: e.target.value })}>
                  <option value="">—</option>
                  {REFUND_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {ts(`refundReason.${r}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
            <Field label={t("reference")} htmlFor="pay-ref" optional={tc("optional")}>
              <Input id="pay-ref" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} dir="auto" />
            </Field>
            <Field label={tc("notes")} htmlFor="pay-note" optional={tc("optional")}>
              <Textarea id="pay-note" rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Field>
            <p className="text-xs text-muted">{t("manualNote")}</p>
            <Button onClick={submit} loading={pending} size="lg">
              {tc("save")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={voiding !== null}
        onOpenChange={(o) => !o && setVoiding(null)}
        title={t("voidTitle")}
        description={t("voidDescription")}
        confirmLabel={t("void")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={() =>
          start(async () => {
            if (voidReason.trim().length < 3) {
              toast.error(te("requiredField"));
              return;
            }
            try {
              const res = await voidPaymentAction(voiding!, voidReason);
              if (!res.ok) return void toast.error(te(res.error));
              toast.success(t("voidedToast"));
              setVoiding(null);
              setVoidReason("");
              router.refresh();
            } catch {
              toast.error(te("network"));
            }
          })
        }
      >
        <Field label={t("voidReason")} htmlFor="void-reason" className="mt-4">
          <Textarea id="void-reason" rows={2} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} maxLength={300} />
        </Field>
      </ConfirmDialog>
    </div>
  );
}
