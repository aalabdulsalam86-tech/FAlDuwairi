"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, Search, Trash2, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Money } from "@/components/app/money";
import { MoneyInput } from "@/components/app/money-input";
import { multiplyMinor, parseMoney, sumMinor, toDecimalString } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import type { QuotationFormValues } from "@/lib/validation/quotation";
import { searchCustomersAction } from "@/app/app/orders/actions";
import { createQuotationAction, updateQuotationAction } from "../actions";

export interface QuoteProduct {
  id: string;
  name: string;
  priceMinor: number;
}

type Item = QuotationFormValues["items"][number];
const EMPTY_ITEM: Item = { productId: "", name: "", quantity: "1", unitPrice: "" };

export function QuotationForm({
  mode,
  quotationId,
  initial,
  currency,
  products,
  canSearchCustomers,
}: {
  mode: "create" | "edit";
  quotationId?: string;
  initial: QuotationFormValues;
  currency: string;
  products: QuoteProduct[];
  canSearchCustomers: boolean;
}) {
  const t = useTranslations("quotations.form");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState<QuotationFormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<{ id: string; name: string; phone: string | null }[]>([]);

  const set = <K extends keyof QuotationFormValues>(key: K, value: QuotationFormValues[K]) => {
    setV((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
  };
  const setItem = (index: number, patch: Partial<Item>) =>
    setV((prev) => ({ ...prev, items: prev.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) }));
  const err = (key: string) => (errors[key] ? te(errors[key] as never) : null);

  useEffect(() => {
    if (!canSearchCustomers || query.trim().length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await searchCustomersAction(query);
        if (!cancelled && res.ok) setSuggestions(res.data.map((c) => ({ id: c.id, name: c.name, phone: c.phone })));
      } catch {
        // Suggestions are optional; typing the name by hand still works.
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, canSearchCustomers]);

  const totals = useMemo(() => {
    const lines = v.items.map((it) => {
      const price = parseMoney(it.unitPrice, currency) ?? 0;
      const qty = Number.parseInt(it.quantity, 10);
      return Number.isFinite(qty) && qty > 0 ? multiplyMinor(price, qty) : 0;
    });
    const subtotal = sumMinor(lines);
    const discount = parseMoney(v.discount, currency) ?? 0;
    const fee = parseMoney(v.deliveryFee, currency) ?? 0;
    return { lines, subtotal, total: subtotal - discount + fee };
  }, [v, currency]);

  const addProduct = (id: string) => {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    setV((prev) => {
      const items = prev.items.length === 1 && !prev.items[0]!.name && !prev.items[0]!.unitPrice ? [] : prev.items;
      return { ...prev, items: [...items, { productId: p.id, name: p.name, quantity: "1", unitPrice: toDecimalString(p.priceMinor, currency) }] };
    });
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      try {
        const res = mode === "create" ? await createQuotationAction(v) : await updateQuotationAction(quotationId!, v);
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(te(res.error));
          return;
        }
        if (mode === "create" && res.data) {
          toast.success(t("created", { number: res.data.quotationNumber }));
          router.push(`/app/quotations/${res.data.id}`);
        } else {
          toast.success(tc("saved"));
          router.push(`/app/quotations/${quotationId}`);
        }
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  };

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserRound className="size-[18px] text-muted" aria-hidden />
              {t("customer")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {canSearchCustomers ? (
              <div className="relative">
                <Field label={t("customerSearch")} htmlFor="q-customer-search" optional={tc("optional")}>
                  <div className="relative">
                    <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                    <Input
                      id="q-customer-search"
                      type="search"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        if (e.target.value.trim().length < 2) setSuggestions([]);
                      }}
                      className="ps-9"
                      autoComplete="off"
                    />
                  </div>
                </Field>
                {suggestions.length > 0 && query.trim().length >= 2 ? (
                  <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-60 overflow-y-auto rounded-md border border-border bg-surface shadow-md">
                    {suggestions.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-start text-sm hover:bg-surface-2"
                          onClick={() => {
                            setV((prev) => ({ ...prev, customerId: c.id, customerName: c.name, customerPhone: c.phone ?? "" }));
                            setQuery("");
                            setSuggestions([]);
                          }}
                        >
                          <span className="truncate">{c.name}</span>
                          {c.phone ? (
                            <span className="num text-muted" dir="ltr">
                              {formatPhone(c.phone)}
                            </span>
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {v.customerId ? (
              <div className="flex items-center justify-between gap-2 rounded-md bg-primary-soft px-3 py-1 text-sm text-primary-soft-foreground">
                <span className="truncate">{v.customerName}</span>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={tc("remove")} onClick={() => set("customerId", "")}>
                  <X />
                </Button>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("customerName")} htmlFor="q-name" optional={tc("optional")} error={err("customerName")}>
                <Input id="q-name" value={v.customerName} maxLength={120} onChange={(e) => set("customerName", e.target.value)} />
              </Field>
              <Field label={t("customerPhone")} htmlFor="q-phone" optional={tc("optional")} error={err("customerPhone")}>
                <Input
                  id="q-phone"
                  type="tel"
                  inputMode="tel"
                  dir="ltr"
                  className="num"
                  value={v.customerPhone}
                  onChange={(e) => set("customerPhone", e.target.value)}
                  aria-invalid={errors.customerPhone ? true : undefined}
                  aria-describedby={errors.customerPhone ? "q-phone-desc" : undefined}
                />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("items")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {products.length > 0 ? (
              <Field label={t("catalogue")} htmlFor="q-catalogue">
                <NativeSelect
                  id="q-catalogue"
                  value=""
                  onChange={(e) => {
                    addProduct(e.target.value);
                    e.currentTarget.value = "";
                  }}
                >
                  <option value="">{t("cataloguePlaceholder")}</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {toDecimalString(p.priceMinor, currency)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
            {errors.items ? (
              <p className="text-sm text-danger-text" role="alert">
                {te(errors.items as never)}
              </p>
            ) : null}
            <ol className="flex flex-col gap-3">
              {v.items.map((it, i) => (
                <li key={i} className="rounded-md border border-border p-3">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_96px_150px_auto] sm:items-end">
                    <Field label={t("itemName")} htmlFor={`q-item-${i}-name`} error={err(`items.${i}.name`)}>
                      <Input
                        id={`q-item-${i}-name`}
                        value={it.name}
                        maxLength={200}
                        placeholder={t("itemNamePlaceholder")}
                        onChange={(e) => setItem(i, { name: e.target.value })}
                      />
                    </Field>
                    <Field label={t("quantity")} htmlFor={`q-item-${i}-qty`} error={err(`items.${i}.quantity`)}>
                      <Input
                        id={`q-item-${i}-qty`}
                        inputMode="numeric"
                        dir="ltr"
                        className="num"
                        value={it.quantity}
                        onChange={(e) => setItem(i, { quantity: e.target.value })}
                      />
                    </Field>
                    <Field label={t("unitPrice")} htmlFor={`q-item-${i}-price`} error={err(`items.${i}.unitPrice`)}>
                      <MoneyInput
                        id={`q-item-${i}-price`}
                        currency={currency}
                        locale={locale}
                        value={it.unitPrice}
                        onChange={(e) => setItem(i, { unitPrice: e.target.value })}
                      />
                    </Field>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("removeItem")}
                      disabled={v.items.length <= 1}
                      onClick={() => setV((prev) => ({ ...prev, items: prev.items.filter((_, j) => j !== i) }))}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <p className="mt-2 text-end text-sm text-muted">
                    <Money minor={totals.lines[i] ?? 0} currency={currency} locale={locale} />
                  </p>
                </li>
              ))}
            </ol>
            <Button
              type="button"
              variant="outline"
              className="self-start"
              disabled={v.items.length >= 100}
              onClick={() => setV((prev) => ({ ...prev, items: [...prev.items, { ...EMPTY_ITEM }] }))}
            >
              <Plus />
              {t("addItem")}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="grid gap-3 pt-5 sm:grid-cols-2">
            <Field label={t("validUntil")} htmlFor="q-valid" optional={tc("optional")} error={err("validUntil")}>
              <Input id="q-valid" type="date" dir="ltr" className="num" value={v.validUntil} onChange={(e) => set("validUntil", e.target.value)} />
            </Field>
            <div className="hidden sm:block" />
            <Field label={t("notes")} htmlFor="q-notes" optional={tc("optional")} hint={t("notesHint")} error={err("notes")} className="sm:col-span-2">
              <Textarea id="q-notes" rows={3} maxLength={2000} dir="auto" value={v.notes} onChange={(e) => set("notes", e.target.value)} aria-describedby="q-notes-desc" />
            </Field>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Card className="lg:sticky lg:top-20">
          <CardHeader>
            <CardTitle>{t("summary")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted">{t("subtotal")}</span>
              <Money minor={totals.subtotal} currency={currency} locale={locale} />
            </div>
            <Field label={t("discount")} htmlFor="q-discount" optional={tc("optional")} error={err("discount")}>
              <MoneyInput id="q-discount" currency={currency} locale={locale} value={v.discount} onChange={(e) => set("discount", e.target.value)} />
            </Field>
            <Field label={t("deliveryFee")} htmlFor="q-fee" optional={tc("optional")} error={err("deliveryFee")}>
              <MoneyInput id="q-fee" currency={currency} locale={locale} value={v.deliveryFee} onChange={(e) => set("deliveryFee", e.target.value)} />
            </Field>
            <div className="flex items-center justify-between border-t border-border pt-3 text-base font-bold">
              <span>{t("total")}</span>
              <Money minor={totals.total} currency={currency} locale={locale} />
            </div>
            <Button type="submit" loading={pending} className="w-full">
              {t("save")}
            </Button>
          </CardContent>
        </Card>
      </div>
    </form>
  );
}
