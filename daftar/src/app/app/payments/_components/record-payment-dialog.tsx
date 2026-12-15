"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/app/money-input";
import { Money } from "@/components/app/money";
import { OrderStatusBadge } from "@/components/app/status-badge";
import { PAYMENT_METHODS } from "@/lib/finance";
import { toDecimalString } from "@/lib/money";
import { formatDate } from "@/lib/format";
import { recordPaymentAction } from "../../orders/actions";
import { searchPayableOrdersAction, type PayableOrder } from "../actions";

/**
 * "Record payment" from the payments page or the global quick action (?new=1): pick an order that still
 * has a balance, then record a manual payment with an idempotency key (a double tap saves once).
 */
export function RecordPaymentDialog({ currency, defaultOpen }: { currency: string; defaultOpen: boolean }) {
  const t = useTranslations("payments.record");
  const tp = useTranslations("payments");
  const ts = useTranslations("statuses");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(defaultOpen);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PayableOrder[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [order, setOrder] = useState<PayableOrder | null>(null);
  const [form, setForm] = useState({ amount: "", method: "cash", reference: "", note: "", key: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  // Debounced search while the picker is showing.
  useEffect(() => {
    if (!open || order) return;
    let cancelled = false;
    const id = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await searchPayableOrdersAction(query);
        if (cancelled) return;
        if (res.ok) setResults(res.data);
        else toast.error(te(res.error));
      } catch {
        if (!cancelled) toast.error(te("network"));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, open, order, te]);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setOrder(null);
      setQuery("");
      setErrors({});
      if (sp.get("new")) {
        const params = new URLSearchParams(sp.toString());
        params.delete("new");
        const qs = params.toString();
        router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
      }
    }
  };

  const pick = (o: PayableOrder) => {
    setOrder(o);
    setErrors({});
    setForm({
      amount: o.outstandingMinor && o.outstandingMinor > 0 ? toDecimalString(o.outstandingMinor, currency) : "",
      method: "cash",
      reference: "",
      note: "",
      key: crypto.randomUUID(),
    });
  };

  const submit = () =>
    start(async () => {
      if (!order) return;
      setErrors({});
      try {
        const res = await recordPaymentAction({
          orderId: order.id,
          kind: "payment",
          amount: form.amount,
          method: form.method,
          reference: form.reference,
          note: form.note,
          idempotencyKey: form.key,
        });
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(te(res.error));
          return;
        }
        toast.success(res.data.duplicate ? t("alreadySaved") : t("saved"));
        onOpenChange(false);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const err = (k: string) => (errors[k] ? (te.has(errors[k] as never) ? te(errors[k] as never) : te("validation")) : null);

  return (
    <>
      <Button onClick={() => onOpenChange(true)}>
        <Plus />
        {t("button")}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent title={t("title")} description={t("description")} closeLabel={tc("close")}>
          {!order ? (
            <div className="flex flex-col gap-3">
              <Field label={t("searchLabel")} htmlFor="pay-order-search">
                <div className="relative">
                  <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                  <Input
                    id="pay-order-search"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("searchPlaceholder")}
                    className="ps-9"
                    autoFocus
                    autoComplete="off"
                  />
                </div>
              </Field>
              <div aria-live="polite" className="min-h-6 text-sm text-muted">
                {searching ? t("searching") : results && results.length === 0 ? t("noOrders") : null}
              </div>
              {results && results.length > 0 ? (
                <ul className="flex flex-col gap-2">
                  {results.map((o) => (
                    <li key={o.id}>
                      <button
                        type="button"
                        onClick={() => pick(o)}
                        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-md border border-border bg-surface px-3 py-2 text-start hover:border-primary/40 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <span className="min-w-0">
                          <span className="num block text-sm font-semibold">{o.orderNumber}</span>
                          <span className="block truncate text-sm text-muted">
                            {o.customerName ?? tp("owed.walkIn")} · {formatDate(o.orderDate, locale, { style: "short" })}
                          </span>
                        </span>
                        <span className="shrink-0 text-end text-sm">
                          <Money minor={o.outstandingMinor} currency={currency} locale={locale} className="font-semibold text-danger-text" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`/app/orders/${order.id}`} className="num font-semibold text-primary hover:underline">
                      {order.orderNumber}
                    </Link>
                    <OrderStatusBadge status={order.status} />
                  </p>
                  <p className="truncate text-sm text-muted">
                    {order.customerName ?? tp("owed.walkIn")} ·{" "}
                    {t("remaining", { amount: order.outstandingMinor === null ? "—" : toDecimalString(order.outstandingMinor, currency) })}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setOrder(null)}>
                  {t("change")}
                </Button>
              </div>
              <Field label={t("amount")} htmlFor="rp-amount" error={err("amount")}>
                <MoneyInput
                  id="rp-amount"
                  currency={currency}
                  locale={locale}
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  aria-invalid={Boolean(errors.amount) || undefined}
                  aria-describedby="rp-amount-desc"
                  autoFocus
                />
              </Field>
              <Field label={t("method")} htmlFor="rp-method">
                <NativeSelect id="rp-method" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {ts(`method.${m}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={t("reference")} htmlFor="rp-ref" optional={tc("optional")} hint={t("referenceHint")}>
                <Input id="rp-ref" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} dir="auto" maxLength={120} />
              </Field>
              <Field label={t("note")} htmlFor="rp-note" optional={tc("optional")}>
                <Textarea id="rp-note" rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={500} />
              </Field>
              <p className="text-xs text-muted">{tp("manualNote")}</p>
              <Button onClick={submit} loading={pending} size="lg">
                {t("save")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
