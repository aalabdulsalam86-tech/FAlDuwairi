"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Minus, PackagePlus, Plus, SlidersHorizontal } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { formatNumber } from "@/lib/format";
import { normalizeDigits } from "@/lib/money";
import { cn } from "@/lib/utils";
import { ADJUST_REASONS, adjustStockSchema, type AdjustReason } from "@/lib/validation/product";
import { fieldErrors } from "@/lib/validation/common";
import { adjustStockAction } from "../actions";

export interface AdjustableProduct {
  id: string;
  name: string;
  stock: number;
  variants: { id: string; name: string; stock: number }[];
}

interface Props {
  products: AdjustableProduct[];
  productId?: string;
  variantId?: string | null;
  label?: string;
  iconOnly?: boolean;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
}

/** Targets that hold stock: each active option, plus the product itself when it has no options or holds stock of its own. */
function targets(p: AdjustableProduct | undefined) {
  if (!p) return [];
  const list = p.variants.map((v) => ({ id: v.id, name: v.name, stock: v.stock }));
  if (p.variants.length === 0 || p.stock !== 0) list.unshift({ id: "", name: "", stock: p.stock });
  return list;
}

/** Button + dialog for a manual stock change (purchase, count adjustment, damage) through app.adjust_stock. */
export function AdjustStockButton(props: Props) {
  const t = useTranslations("inventory.adjust");
  const tr = useTranslations("inventory.reasons");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const ti = useTranslations("inventory");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const initial = () => ({
    productId: props.productId ?? props.products[0]?.id ?? "",
    variantId: props.variantId ?? "",
    reason: "purchase" as AdjustReason,
    direction: "in" as "in" | "out",
    quantity: "",
    note: "",
  });
  const [form, setForm] = useState(initial);

  const product = props.products.find((p) => p.id === form.productId);
  const options = targets(product);
  const target = options.find((o) => o.id === form.variantId) ?? options[0];
  const qty = /^\d+$/.test(form.quantity.trim()) ? Number.parseInt(form.quantity.trim(), 10) : null;
  const sign = form.reason === "purchase" ? 1 : form.reason === "damaged" ? -1 : form.direction === "out" ? -1 : 1;
  const after = target && qty ? target.stock + sign * qty : null;

  const err = (k: string) => {
    const key = errors[k];
    if (!key) return null;
    if (ti.has(`errors.${key}` as never)) return ti(`errors.${key}` as never);
    return te.has(key as never) ? te(key as never) : te("validation");
  };

  const submit = () => {
    const raw = { ...form, variantId: target?.id ?? "" };
    const local = adjustStockSchema.safeParse(raw);
    if (!local.success) {
      setErrors(fieldErrors(local.error));
      return;
    }
    if (after !== null && sign < 0 && after < 0) {
      setErrors({ quantity: "exceedsStock" });
      return;
    }
    setErrors({});
    start(async () => {
      try {
        const res = await adjustStockAction(raw);
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(te(res.error));
          return;
        }
        toast.success(t("saved", { stock: res.data.stock }));
        setOpen(false);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  };

  const label = props.label ?? t("button");
  const reasonIcon = { purchase: <PackagePlus />, adjustment: <SlidersHorizontal />, damaged: <Minus /> } as const;

  return (
    <>
      <Button
        type="button"
        variant={props.variant ?? "outline"}
        size={props.iconOnly ? "icon" : (props.size ?? "md")}
        aria-label={props.iconOnly ? label : undefined}
        className={props.className}
        onClick={() => {
          setForm(initial());
          setErrors({});
          setOpen(true);
        }}
        disabled={props.products.length === 0}
      >
        <SlidersHorizontal />
        {props.iconOnly ? null : label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t("title")} description={t("description")} closeLabel={tc("close")}>
          <div className="flex flex-col gap-3">
            {!props.productId ? (
              <Field label={t("product")} htmlFor="adj-product" error={err("productId")}>
                <NativeSelect
                  id="adj-product"
                  value={form.productId}
                  onChange={(e) => setForm({ ...form, productId: e.target.value, variantId: "" })}
                >
                  {props.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : (
              <p className="font-medium">{product?.name}</p>
            )}
            {options.length > 1 ? (
              <Field label={t("option")} htmlFor="adj-variant" error={err("variantId")}>
                <NativeSelect id="adj-variant" value={target?.id ?? ""} onChange={(e) => setForm({ ...form, variantId: e.target.value })}>
                  {options.map((o) => (
                    <option key={o.id || "product"} value={o.id}>
                      {o.id ? o.name : t("noOption")}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">{t("reason")}</legend>
              <div className="grid grid-cols-3 gap-2">
                {ADJUST_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={form.reason === r}
                    onClick={() => setForm({ ...form, reason: r })}
                    className={cn(
                      "flex min-h-11 flex-col items-center justify-center gap-1 rounded-md border px-2 py-2 text-xs font-medium [&_svg]:size-4",
                      form.reason === r
                        ? "border-primary bg-primary-soft text-primary-soft-foreground"
                        : "border-border-strong bg-surface text-foreground hover:bg-surface-2",
                    )}
                  >
                    {reasonIcon[r]}
                    {tr(r)}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted">{t(`reasonHint.${form.reason}`)}</p>
            </fieldset>
            {form.reason === "adjustment" ? (
              <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("direction")}>
                {(["in", "out"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={form.direction === d}
                    onClick={() => setForm({ ...form, direction: d })}
                    className={cn(
                      "flex min-h-11 items-center justify-center gap-1.5 rounded-md border text-sm font-medium [&_svg]:size-4",
                      form.direction === d
                        ? "border-primary bg-primary-soft text-primary-soft-foreground"
                        : "border-border-strong bg-surface hover:bg-surface-2",
                    )}
                  >
                    {d === "in" ? <Plus /> : <Minus />}
                    {t(d === "in" ? "add" : "remove")}
                  </button>
                ))}
              </div>
            ) : null}
            <Field label={t("quantity")} htmlFor="adj-qty" error={err("quantity")} hint={t("quantityHint")}>
              <Input
                id="adj-qty"
                inputMode="numeric"
                dir="ltr"
                className="num"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: normalizeDigits(e.target.value).replace(/\D/g, "") })}
                autoFocus
                aria-describedby="adj-qty-desc"
              />
            </Field>
            {target ? (
              <p className="rounded-md bg-surface-2 px-3 py-2 text-sm">
                {t("current")} <span className="num font-semibold">{formatNumber(target.stock, locale)}</span>
                {after !== null ? (
                  <>
                    {" · "}
                    {t("after")}{" "}
                    <span className={cn("num font-semibold", after < 0 && "text-danger-text")}>{formatNumber(after, locale)}</span>
                  </>
                ) : null}
              </p>
            ) : null}
            <Field label={tc("notes")} htmlFor="adj-note" optional={tc("optional")} error={err("note")}>
              <Textarea
                id="adj-note"
                rows={2}
                maxLength={300}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder={t("notePlaceholder")}
              />
            </Field>
            <Button onClick={submit} loading={pending} size="lg">
              {tc("save")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
