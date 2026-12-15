"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch, type FieldPath } from "react-hook-form";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronDown, Gift, MapPin, Minus, Plus, Search, Trash2, UserRound, WifiOff, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/app/money-input";
import { Money } from "@/components/app/money";
import { UpgradePrompt } from "@/components/app/upgrade-prompt";
import { cn } from "@/lib/utils";
import { calculateOrderAmounts, FinanceError, PAYMENT_METHODS } from "@/lib/finance";
import { parseMoney, toDecimalString } from "@/lib/money";
import { AREAS, GOVERNORATES, isGovernorate } from "@/lib/kuwait/areas";
import { CHANNELS, PRIORITIES } from "@/lib/validation/order";
import { formatPhone } from "@/lib/phone";
import { createOrderAction, searchCustomersAction, updateOrderAction } from "../actions";
import type { CustomerSuggestion } from "@/server/services/customer-lookup";
import { EMPTY_ADDRESS, EMPTY_ITEM, type AddressValues, type ItemValues, type OrderFormValues, type ProductOption } from "./form-values";

interface Props {
  mode: "create" | "edit";
  orderId?: string;
  initial: OrderFormValues;
  businessId: string;
  currency: string;
  products: ProductOption[];
  zones: { governorate: string; area: string | null; feeMinor: number }[];
  slots: string[];
  assignees: { userId: string; name: string; role: string }[];
  canSeeCosts: boolean;
  canRecordPayment: boolean;
  canCreateCustomers: boolean;
  /** Shows the upgrade button when the monthly order limit is reached. */
  canManageBilling?: boolean;
  initialCustomer: { id: string; name: string; phone: string | null } | null;
}

function newRequestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}`;
}

export function OrderForm(props: Props) {
  const t = useTranslations("orders.form");
  const te = useTranslations("errors");
  const ts = useTranslations("statuses");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [online, setOnline] = useState(true);
  const draftKey = `daftar-order-draft:${props.businessId}:${props.mode === "edit" ? props.orderId : "new"}`;

  const form = useForm<OrderFormValues>({ defaultValues: props.initial, mode: "onBlur" });
  const { register, control, setValue, getValues, handleSubmit, reset, formState } = form;
  const items = useFieldArray({ control, name: "items" });
  const values = useWatch({ control }) as OrderFormValues;
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [restorable, setRestorable] = useState<OrderFormValues | null>(null);
  const [limitHit, setLimitHit] = useState(false);
  const [open, setOpen] = useState({ delivery: props.initial.fulfillment !== "none", payment: false, more: false, gift: Boolean(props.initial.giftMessage || props.initial.recipientName) });
  const submitting = useRef(false);

  // Offline-safe local draft: kept on this device until the server confirms the save.
  useEffect(() => {
    const saved = localStorage.getItem(draftKey);
    if (saved) {
      try {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring a device-local draft after mount
        setRestorable(JSON.parse(saved) as OrderFormValues);
      } catch {
        localStorage.removeItem(draftKey);
      }
    }
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [draftKey]);

  useEffect(() => {
    if (!formState.isDirty) return;
    const id = setTimeout(() => localStorage.setItem(draftKey, JSON.stringify(getValues())), 600);
    return () => clearTimeout(id);
  }, [values, formState.isDirty, draftKey, getValues]);

  const totals = useMemo(() => {
    const m = (s: string | undefined) => parseMoney(s ?? "", props.currency);
    try {
      const lines = (values.items ?? []).map((i) => ({
        quantity: Math.max(1, Number.parseInt(i?.quantity ?? "1", 10) || 1),
        unitPriceMinor: m(i?.unitPrice) ?? 0,
        unitCostMinor: m(i?.unitCost),
      }));
      if (lines.length === 0) return null;
      const a = calculateOrderAmounts({
        items: lines,
        discountMinor: m(values.discount) ?? 0,
        deliveryFeeMinor: m(values.deliveryFee) ?? 0,
      });
      const deposit = m(values.deposit?.amount) ?? 0;
      return { ...a, deposit, remaining: a.totalMinor - deposit, error: null as string | null };
    } catch (e) {
      return e instanceof FinanceError && e.code === "DISCOUNT_EXCEEDS_SUBTOTAL" ? { error: "discount_exceeds_subtotal" } : null;
    }
  }, [values, props.currency]);

  const fieldError = (path: string) => {
    const key = serverErrors[path];
    return key ? (te.has(key as never) ? te(key as never) : te("validation")) : null;
  };

  // Delivery fee from the merchant's zone table when an area is picked.
  const applyZoneFee = (governorate: string, area: string) => {
    const zone =
      props.zones.find((z) => z.governorate === governorate && z.area === area) ??
      props.zones.find((z) => z.governorate === governorate && z.area === null);
    if (zone && !getValues("deliveryFee")) setValue("deliveryFee", toDecimalString(zone.feeMinor, props.currency), { shouldDirty: true });
  };

  const submit = (status: OrderFormValues["status"]) =>
    handleSubmit(() => {
      if (submitting.current) return;
      submitting.current = true;
      setServerErrors({});
      const raw = { ...getValues(), status };
      start(async () => {
        try {
          const res = props.mode === "create" ? await createOrderAction(raw) : await updateOrderAction(props.orderId!, raw);
          if (!res.ok) {
            if (res.fieldErrors) setServerErrors(res.fieldErrors);
            if (res.error === "plan_limit") setLimitHit(true);
            toast.error(te(res.error));
            return;
          }
          localStorage.removeItem(draftKey);
          const data = res.data as { id?: string; orderNumber?: string; warnings: string[] };
          for (const w of data.warnings ?? []) toast.warning(t(`warnings.${w}` as never));
          if (props.mode === "create") {
            toast.success(t("created", { number: data.orderNumber ?? "" }));
            reset({ ...props.initial, clientRequestId: newRequestId() });
            router.push(`/app/orders/${data.id}`);
          } else {
            toast.success(tc("saved"));
            router.push(`/app/orders/${props.orderId}`);
          }
          router.refresh();
        } catch {
          // Network failure: nothing was confirmed by the server. The draft stays on this device and the same
          // request id is reused on retry, so the order cannot be created twice.
          toast.error(te("network"));
        } finally {
          submitting.current = false;
        }
      });
    });

  const governorate = values.address?.governorate ?? "";
  const areaOptions = isGovernorate(governorate) ? AREAS[governorate] : [];

  return (
    <form onSubmit={(e) => e.preventDefault()} noValidate className="pb-32 lg:pb-8">
      {!online ? (
        <div role="status" className="mb-4 flex items-center gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-text">
          <WifiOff className="size-4" />
          {tc("offline")}
        </div>
      ) : null}
      {restorable ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-info/30 bg-info-soft px-3 py-2 text-sm text-info">
          <span className="flex-1">{t("restoreDraft")}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              reset({ ...restorable, clientRequestId: restorable.clientRequestId || newRequestId() });
              setRestorable(null);
            }}
          >
            {t("restore")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              localStorage.removeItem(draftKey);
              setRestorable(null);
            }}
          >
            {t("discard")}
          </Button>
        </div>
      ) : null}

      {limitHit ? (
        <div className="mb-4">
          <UpgradePrompt href="/app/subscription?limit=orders" canManageBilling={props.canManageBilling ?? false} />
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          <CustomerSection form={form} initialCustomer={props.initialCustomer} canCreate={props.canCreateCustomers} onAddress={(a) => {
            setValue("fulfillment", "delivery");
            setOpen((o) => ({ ...o, delivery: true }));
            setValue("address", { ...EMPTY_ADDRESS, ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v ?? ""])) } as AddressValues, { shouldDirty: true });
            if (a.governorate && a.area) applyZoneFee(a.governorate, a.area);
          }} />

          <Card>
            <CardHeader>
              <CardTitle>{t("items")}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <ProductPicker
                products={props.products}
                currency={props.currency}
                onPick={(p, v) => {
                  const price = v?.priceMinor ?? p.priceMinor;
                  const cost = v?.costMinor ?? p.costMinor;
                  const first = getValues("items.0");
                  const line: ItemValues = {
                    productId: p.id,
                    variantId: v?.id ?? "",
                    name: v ? `${p.name} — ${v.name}` : p.name,
                    options: "",
                    quantity: "1",
                    unitPrice: toDecimalString(price, props.currency),
                    unitCost: cost === null ? "" : toDecimalString(cost, props.currency),
                  };
                  if (items.fields.length === 1 && first && !first.name && !first.unitPrice) items.update(0, line);
                  else items.append(line);
                }}
              />
              <ul className="flex flex-col gap-3">
                {items.fields.map((field, index) => (
                  <li key={field.id} className="rounded-lg border border-border bg-surface-2/40 p-3">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                      <Field label={t("itemName")} htmlFor={`items.${index}.name`} error={fieldError(`items.${index}.name`)}>
                        <Input id={`items.${index}.name`} {...register(`items.${index}.name`)} placeholder={t("itemNamePlaceholder")} />
                      </Field>
                      <div className="flex items-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("removeItem")}
                          disabled={items.fields.length === 1}
                          onClick={() => items.remove(index)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[140px_minmax(0,1fr)_minmax(0,1fr)]">
                      <QuantityStepper form={form} index={index} label={t("quantity")} />
                      <Field label={t("unitPrice")} htmlFor={`items.${index}.unitPrice`} error={fieldError(`items.${index}.unitPrice`)}>
                        <MoneyInput id={`items.${index}.unitPrice`} currency={props.currency} locale={locale} {...register(`items.${index}.unitPrice`)} />
                      </Field>
                      {props.canSeeCosts ? (
                        <Field label={t("unitCost")} htmlFor={`items.${index}.unitCost`} optional={tc("optional")} error={fieldError(`items.${index}.unitCost`)} className="col-span-2 sm:col-span-1">
                          <MoneyInput id={`items.${index}.unitCost`} currency={props.currency} locale={locale} {...register(`items.${index}.unitCost`)} />
                        </Field>
                      ) : null}
                    </div>
                    <Input className="mt-2 h-10 text-sm" placeholder={t("itemOptionsPlaceholder")} aria-label={t("itemOptions")} {...register(`items.${index}.options`)} />
                  </li>
                ))}
              </ul>
              <Button type="button" variant="outline" onClick={() => items.append({ ...EMPTY_ITEM })}>
                <Plus />
                {t("addCustomItem")}
              </Button>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("discount")} htmlFor="discount" optional={tc("optional")} error={fieldError("discount") ?? (totals && "error" in totals && totals.error ? te("discount_exceeds_subtotal") : null)}>
                  <MoneyInput id="discount" currency={props.currency} locale={locale} {...register("discount")} />
                </Field>
                <Field label={t("deliveryFee")} htmlFor="deliveryFee" optional={tc("optional")} error={fieldError("deliveryFee")}>
                  <MoneyInput id="deliveryFee" currency={props.currency} locale={locale} {...register("deliveryFee")} />
                </Field>
              </div>
            </CardContent>
          </Card>

          <Section title={t("delivery")} icon={<MapPin />} open={open.delivery} onToggle={() => setOpen((o) => ({ ...o, delivery: !o.delivery }))}>
            <div className="flex flex-col gap-3">
              <div role="radiogroup" aria-label={t("fulfillment")} className="grid grid-cols-3 gap-2">
                {(["delivery", "pickup", "none"] as const).map((f) => (
                  <label key={f} className={cn("flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-border-strong px-2 text-center text-sm", values.fulfillment === f && "border-primary bg-primary-soft font-medium text-primary-soft-foreground")}>
                    <input type="radio" value={f} className="sr-only" {...register("fulfillment")} />
                    {ts(`fulfillment.${f}`)}
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label={values.fulfillment === "pickup" ? t("pickupDate") : t("deliveryDate")} htmlFor="deliveryDate" optional={tc("optional")} error={fieldError("deliveryDate")}>
                  <Input id="deliveryDate" type="date" {...register("deliveryDate")} />
                </Field>
                <Field label={t("deliverySlot")} htmlFor="deliverySlot" optional={tc("optional")}>
                  {props.slots.length > 0 ? (
                    <NativeSelect id="deliverySlot" {...register("deliverySlot")}>
                      <option value="">—</option>
                      {props.slots.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Input id="deliverySlot" type="time" {...register("deliverySlot")} />
                  )}
                </Field>
              </div>
              {values.fulfillment === "delivery" ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Field label={t("address.governorate")} htmlFor="address.governorate">
                    <NativeSelect
                      id="address.governorate"
                      {...register("address.governorate", { onChange: () => setValue("address.area", "") })}
                    >
                      <option value="">—</option>
                      {GOVERNORATES.map((g) => (
                        <option key={g} value={g}>
                          {ts(`governorate.${g}`)}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label={t("address.area")} htmlFor="address.area">
                    <Input
                      id="address.area"
                      list="area-options"
                      autoComplete="off"
                      {...register("address.area", {
                        onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
                          const match = areaOptions.find((a) => a.ar === e.target.value || a.en === e.target.value);
                          if (match) {
                            setValue("address.area", match.slug);
                            applyZoneFee(governorate, match.slug);
                          }
                        },
                      })}
                    />
                    <datalist id="area-options">
                      {areaOptions.map((a) => (
                        <option key={a.slug} value={locale === "ar" ? a.ar : a.en} />
                      ))}
                    </datalist>
                  </Field>
                  {(["block", "street", "avenue", "building", "floor", "apartment"] as const).map((k) => (
                    <Field key={k} label={t(`address.${k}`)} htmlFor={`address.${k}`}>
                      <Input id={`address.${k}`} {...register(`address.${k}`)} inputMode={k === "block" || k === "floor" ? "numeric" : undefined} />
                    </Field>
                  ))}
                  <Field label={t("address.paciNumber")} htmlFor="address.paciNumber" error={fieldError("address.paciNumber")}>
                    <Input id="address.paciNumber" inputMode="numeric" dir="ltr" {...register("address.paciNumber")} />
                  </Field>
                  <Field label={t("address.landmark")} htmlFor="address.landmark" className="col-span-2">
                    <Input id="address.landmark" {...register("address.landmark")} />
                  </Field>
                  <Field label={t("address.mapsUrl")} htmlFor="address.mapsUrl" className="col-span-2 sm:col-span-3" error={fieldError("address.mapsUrl")}>
                    <Input id="address.mapsUrl" type="url" dir="ltr" placeholder="https://maps.app.goo.gl/…" {...register("address.mapsUrl")} />
                  </Field>
                  <Field label={t("address.instructions")} htmlFor="address.instructions" className="col-span-2 sm:col-span-3">
                    <Input id="address.instructions" {...register("address.instructions")} />
                  </Field>
                </div>
              ) : null}
            </div>
          </Section>

          <Section title={t("gift")} icon={<Gift />} open={open.gift} onToggle={() => setOpen((o) => ({ ...o, gift: !o.gift }))}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("recipientName")} htmlFor="recipientName">
                <Input id="recipientName" {...register("recipientName")} />
              </Field>
              <Field label={t("recipientPhone")} htmlFor="recipientPhone" error={fieldError("recipientPhone")}>
                <Input id="recipientPhone" type="tel" dir="ltr" inputMode="tel" {...register("recipientPhone")} />
              </Field>
              <Field label={t("giftMessage")} htmlFor="giftMessage" className="col-span-2">
                <Textarea id="giftMessage" rows={2} {...register("giftMessage")} />
              </Field>
              <label className="col-span-2 flex min-h-11 items-center gap-3 text-sm">
                <Checkbox {...register("isAnonymousGift")} />
                {t("anonymousGift")}
              </label>
            </div>
          </Section>

          <Section title={t("moreDetails")} open={open.more} onToggle={() => setOpen((o) => ({ ...o, more: !o.more }))}>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("channel")} htmlFor="channel">
                <NativeSelect id="channel" {...register("channel")}>
                  <option value="">—</option>
                  {CHANNELS.filter((c) => c !== "storefront").map((c) => (
                    <option key={c} value={c}>
                      {ts(`channel.${c}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={t("priority")} htmlFor="priority">
                <NativeSelect id="priority" {...register("priority")}>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {ts(`priority.${p}`)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={t("orderDate")} htmlFor="orderDate">
                <Input id="orderDate" type="date" {...register("orderDate")} />
              </Field>
              <Field label={t("prepDate")} htmlFor="prepDate" optional={tc("optional")}>
                <Input id="prepDate" type="date" {...register("prepDate")} />
              </Field>
              {props.assignees.length > 1 ? (
                <>
                  <Field label={t("assignedTo")} htmlFor="assignedTo">
                    <NativeSelect id="assignedTo" {...register("assignedTo")}>
                      <option value="">—</option>
                      {props.assignees.map((a) => (
                        <option key={a.userId} value={a.userId}>
                          {a.name} · {ts(`role.${a.role}` as never)}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label={t("driver")} htmlFor="driverId">
                    <NativeSelect id="driverId" {...register("driverId")}>
                      <option value="">—</option>
                      {props.assignees.map((a) => (
                        <option key={a.userId} value={a.userId}>
                          {a.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                </>
              ) : null}
              <Field label={t("customerNotes")} htmlFor="customerNotes" className="col-span-2">
                <Textarea id="customerNotes" rows={2} {...register("customerNotes")} />
              </Field>
              <Field label={t("internalNotes")} htmlFor="internalNotes" className="col-span-2" hint={t("internalNotesHint")}>
                <Textarea id="internalNotes" rows={2} {...register("internalNotes")} />
              </Field>
              {props.canSeeCosts ? (
                <>
                  <p className="col-span-2 mt-1 text-sm font-medium">{t("orderCosts")}</p>
                  <p className="col-span-2 -mt-2 text-xs text-muted">{t("orderCostsHint")}</p>
                  {(["customizationCost", "packagingCost", "courierCost", "processingFee"] as const).map((k) => (
                    <Field key={k} label={t(k)} htmlFor={k} error={fieldError(k)}>
                      <MoneyInput id={k} currency={props.currency} locale={locale} {...register(k)} />
                    </Field>
                  ))}
                </>
              ) : null}
            </div>
          </Section>
        </div>

        <aside className="flex flex-col gap-4">
          {props.canRecordPayment && props.mode === "create" ? (
            <Card>
              <CardHeader>
                <CardTitle>{t("paymentReceived")}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <Field label={t("depositAmount")} htmlFor="deposit.amount" optional={tc("optional")} error={fieldError("deposit.amount")}>
                  <MoneyInput id="deposit.amount" currency={props.currency} locale={locale} {...register("deposit.amount")} />
                </Field>
                <div className="flex flex-wrap gap-2">
                  {totals && "totalMinor" in totals && totals.totalMinor > 0 ? (
                    <Button type="button" size="sm" variant="secondary" onClick={() => setValue("deposit.amount", toDecimalString(totals.totalMinor, props.currency), { shouldDirty: true })}>
                      {t("paidInFull")}
                    </Button>
                  ) : null}
                </div>
                <Field label={t("paymentMethod")} htmlFor="deposit.method">
                  <NativeSelect id="deposit.method" {...register("deposit.method")}>
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {ts(`method.${m}`)}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label={t("paymentReference")} htmlFor="deposit.reference" optional={tc("optional")}>
                  <Input id="deposit.reference" dir="auto" {...register("deposit.reference")} />
                </Field>
                <Field label={t("paymentLink")} htmlFor="paymentLink" optional={tc("optional")} hint={t("paymentLinkHint")} error={fieldError("paymentLink")}>
                  <Input id="paymentLink" type="url" dir="ltr" placeholder="https://" {...register("paymentLink")} />
                </Field>
              </CardContent>
            </Card>
          ) : null}
          <Card className="hidden lg:block">
            <CardContent>
              <Totals totals={totals} currency={props.currency} locale={locale} />
              <SubmitButtons mode={props.mode} pending={pending} onSubmit={submit} status={props.initial.status} />
            </CardContent>
          </Card>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 border-t border-border bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted">{t("total")}</p>
            <p className="text-lg font-bold">
              <Money minor={totals && "totalMinor" in totals ? totals.totalMinor : 0} currency={props.currency} locale={locale} />
            </p>
          </div>
          <SubmitButtons mode={props.mode} pending={pending} onSubmit={submit} status={props.initial.status} compact />
        </div>
      </div>
    </form>
  );
}

function SubmitButtons({
  mode,
  pending,
  onSubmit,
  status,
  compact,
}: {
  mode: "create" | "edit";
  pending: boolean;
  onSubmit: (s: OrderFormValues["status"]) => () => void;
  status: OrderFormValues["status"];
  compact?: boolean;
}) {
  const t = useTranslations("orders.form");
  if (mode === "edit") {
    return (
      <Button type="button" className={cn(!compact && "mt-4 w-full")} size="lg" loading={pending} onClick={onSubmit(status)}>
        {t("saveChanges")}
      </Button>
    );
  }
  return (
    <div className={cn("flex gap-2", !compact && "mt-4 flex-col")}>
      <Button type="button" size="lg" loading={pending} onClick={onSubmit("confirmed")} className={cn(!compact && "w-full")}>
        {t("saveConfirmed")}
      </Button>
      {!compact ? (
        <>
          <Button type="button" variant="outline" disabled={pending} onClick={onSubmit("pending")}>
            {t("savePending")}
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={onSubmit("draft")}>
            {t("saveDraft")}
          </Button>
        </>
      ) : null}
    </div>
  );
}

function Totals({
  totals,
  currency,
  locale,
}: {
  totals: ({ subtotalMinor: number; discountMinor: number; deliveryFeeMinor: number; totalMinor: number; deposit: number; remaining: number } | { error: string }) | null;
  currency: string;
  locale: string;
}) {
  const t = useTranslations("orders.form");
  if (!totals || !("totalMinor" in totals)) return <p className="text-sm text-muted">{t("totalsEmpty")}</p>;
  const row = (label: string, minor: number, strong = false) => (
    <div className={cn("flex items-center justify-between gap-3 py-1 text-sm", strong && "text-base font-bold")}>
      <span className={strong ? "" : "text-muted"}>{label}</span>
      <Money minor={minor} currency={currency} locale={locale} />
    </div>
  );
  return (
    <div>
      {row(t("subtotal"), totals.subtotalMinor)}
      {totals.discountMinor ? row(t("discount"), -totals.discountMinor) : null}
      {totals.deliveryFeeMinor ? row(t("deliveryFee"), totals.deliveryFeeMinor) : null}
      <div className="my-2 border-t border-border" />
      {row(t("total"), totals.totalMinor, true)}
      {totals.deposit ? row(t("depositAmount"), totals.deposit) : null}
      {totals.deposit ? row(t("remaining"), totals.remaining) : null}
    </div>
  );
}

function Section({
  title,
  icon,
  open,
  onToggle,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 px-4 text-start sm:px-5">
        {icon ? <span className="text-muted [&_svg]:size-[18px]">{icon}</span> : null}
        <span className="flex-1 font-semibold">{title}</span>
        <ChevronDown className={cn("size-5 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open ? <CardContent className="pt-0">{children}</CardContent> : null}
    </Card>
  );
}

function QuantityStepper({ form, index, label }: { form: ReturnType<typeof useForm<OrderFormValues>>; index: number; label: string }) {
  const name = `items.${index}.quantity` as FieldPath<OrderFormValues>;
  const value = Number.parseInt(String(form.watch(name) ?? "1"), 10) || 1;
  const set = (n: number) => form.setValue(name, String(Math.max(1, n)), { shouldDirty: true });
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      <div className="flex h-11 items-center rounded-md border border-border-strong bg-surface">
        <button type="button" className="flex size-11 items-center justify-center text-muted" onClick={() => set(value - 1)} aria-label="-1">
          <Minus className="size-4" />
        </button>
        <input
          id={name}
          inputMode="numeric"
          className="num h-full w-full min-w-0 bg-transparent text-center outline-none"
          {...form.register(name)}
        />
        <button type="button" className="flex size-11 items-center justify-center text-muted" onClick={() => set(value + 1)} aria-label="+1">
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  );
}

function ProductPicker({
  products,
  currency,
  onPick,
}: {
  products: ProductOption[];
  currency: string;
  onPick: (p: ProductOption, v?: ProductOption["variants"][number]) => void;
}) {
  const t = useTranslations("orders.form");
  const locale = useLocale();
  const [q, setQ] = useState("");
  const [openList, setOpenList] = useState(false);
  if (products.length === 0) return <p className="text-sm text-muted">{t("noProductsYet")}</p>;
  const term = q.trim().toLowerCase();
  const filtered = products.filter((p) => !term || p.name.toLowerCase().includes(term)).slice(0, 30);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute start-3 top-3.5 size-4 text-muted" />
      <Input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpenList(true);
        }}
        onFocus={() => setOpenList(true)}
        onBlur={() => setTimeout(() => setOpenList(false), 150)}
        placeholder={t("searchProducts")}
        aria-label={t("searchProducts")}
        className="ps-9"
        role="combobox"
        aria-expanded={openList}
        aria-controls="product-options"
      />
      {openList ? (
        <ul id="product-options" role="listbox" className="absolute inset-x-0 top-12 z-20 max-h-72 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-[var(--shadow-raised)]">
          {filtered.length === 0 ? <li className="px-3 py-2 text-sm text-muted">{t("noMatches")}</li> : null}
          {filtered.flatMap((p) => {
            const rows = p.variants.length
              ? p.variants.map((v) => ({ key: v.id, label: `${p.name} — ${v.name}`, price: v.priceMinor ?? p.priceMinor, pick: () => onPick(p, v) }))
              : [{ key: p.id, label: p.name, price: p.priceMinor, pick: () => onPick(p) }];
            return rows.map((r) => (
              <li key={r.key} role="option" aria-selected={false}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    r.pick();
                    setQ("");
                    setOpenList(false);
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-3 text-start text-sm hover:bg-surface-2"
                >
                  <span className="truncate">{r.label}</span>
                  <Money minor={r.price} currency={currency} locale={locale} className="text-muted" />
                </button>
              </li>
            ));
          })}
        </ul>
      ) : null}
    </div>
  );
}

function CustomerSection({
  form,
  initialCustomer,
  canCreate,
  onAddress,
}: {
  form: ReturnType<typeof useForm<OrderFormValues>>;
  initialCustomer: { id: string; name: string; phone: string | null } | null;
  canCreate: boolean;
  onAddress: (a: NonNullable<CustomerSuggestion["defaultAddress"]>) => void;
}) {
  const t = useTranslations("orders.form");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [selected, setSelected] = useState(initialCustomer);
  const [suggestions, setSuggestions] = useState<CustomerSuggestion[]>([]);
  const name = form.watch("customerName");
  const phone = form.watch("customerPhone");
  const query = (phone && phone.replace(/\D/g, "").length >= 4 ? phone : name) ?? "";

  useEffect(() => {
    if (selected || query.trim().length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale suggestions
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const id = setTimeout(async () => {
      try {
        const res = await searchCustomersAction(query);
        if (!cancelled && res.ok) setSuggestions(res.data);
      } catch {
        /* offline: no suggestions */
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, selected]);

  const choose = (c: CustomerSuggestion) => {
    setSelected({ id: c.id, name: c.name, phone: c.phone });
    form.setValue("customerId", c.id, { shouldDirty: true });
    form.setValue("customerName", c.name);
    form.setValue("customerPhone", c.phone ?? "");
    setSuggestions([]);
    if (c.defaultAddress) onAddress(c.defaultAddress);
    if (c.outstandingMinor > 0) toast.info(t("customerHasBalance"));
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserRound className="size-[18px] text-muted" />
          {t("customer")}
        </CardTitle>
        <span className="text-xs text-muted">{tc("optional")}</span>
      </CardHeader>
      <CardContent>
        {selected ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary-soft px-3 py-2">
            <div className="min-w-0">
              <p className="truncate font-medium">{selected.name}</p>
              {selected.phone ? <p className="num text-sm text-muted ltr">{formatPhone(selected.phone)}</p> : null}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("changeCustomer")}
              onClick={() => {
                setSelected(null);
                form.setValue("customerId", "");
              }}
            >
              <X />
            </Button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("customerName")} htmlFor="customerName">
              <Input id="customerName" autoComplete="off" {...form.register("customerName")} placeholder={t("customerNamePlaceholder")} />
            </Field>
            <Field label={t("customerPhone")} htmlFor="customerPhone" hint={canCreate ? t("customerPhoneHint") : undefined}>
              <Input id="customerPhone" type="tel" inputMode="tel" dir="ltr" autoComplete="off" {...form.register("customerPhone")} placeholder="9XXX XXXX" />
            </Field>
            {suggestions.length > 0 ? (
              <div className="sm:col-span-2">
                <p className="mb-1.5 text-xs font-medium text-muted">{t("existingCustomers")}</p>
                <ul className="flex flex-col gap-1">
                  {suggestions.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => choose(c)}
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md border border-border px-3 text-start text-sm hover:bg-surface-2"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{c.name}</span>
                          {c.phone ? <span className="num block text-xs text-muted ltr">{formatPhone(c.phone)}</span> : null}
                        </span>
                        <span className="shrink-0 text-xs text-muted">
                          {t("ordersCount", { count: c.orderCount })}
                          {c.outstandingMinor > 0 ? (
                            <>
                              {" · "}
                              <Money minor={c.outstandingMinor} currency="KWD" locale={locale} className="text-danger-text" />
                            </>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
