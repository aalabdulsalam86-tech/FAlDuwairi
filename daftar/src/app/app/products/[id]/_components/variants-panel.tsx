"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Money } from "@/components/app/money";
import { MoneyInput } from "@/components/app/money-input";
import { formatNumber } from "@/lib/format";
import { toDecimalString } from "@/lib/money";
import { cn } from "@/lib/utils";
import { fieldErrors } from "@/lib/validation/common";
import { variantInputSchema } from "@/lib/validation/product";
import type { VariantRow } from "@/server/services/products";
import { deleteVariantAction, moveVariantAction, saveVariantAction } from "../../actions";

interface Props {
  productId: string;
  variants: VariantRow[];
  currency: string;
  productPriceMinor: number;
  productCostMinor: number | null;
  canWrite: boolean;
  canSeeCosts: boolean;
  tracked: boolean;
  canSetStock: boolean;
}

interface VariantForm {
  name: string;
  price: string;
  cost: string;
  sku: string;
  isActive: boolean;
  openingStock: string;
}

const EMPTY: VariantForm = { name: "", price: "", cost: "", sku: "", isActive: true, openingStock: "" };

export function VariantsPanel(props: Props) {
  const t = useTranslations("products.variants");
  const tp = useTranslations("products");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState<{ id: string | null } | null>(null);
  const [form, setForm] = useState<VariantForm>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<VariantRow | null>(null);

  const err = (k: string) => {
    const key = errors[k];
    if (!key) return null;
    if (tp.has(`errors.${key}` as never)) return tp(`errors.${key}` as never);
    return te.has(key as never) ? te(key as never) : te("validation");
  };

  const openEditor = (v: VariantRow | null) => {
    setErrors({});
    setForm(
      v
        ? {
            name: v.name,
            price: v.priceMinor === null ? "" : toDecimalString(v.priceMinor, props.currency),
            cost: v.costMinor === null ? "" : toDecimalString(v.costMinor, props.currency),
            sku: v.sku ?? "",
            isActive: v.isActive,
            openingStock: "",
          }
        : EMPTY,
    );
    setEditing({ id: v?.id ?? null });
  };

  const save = () => {
    const local = variantInputSchema(props.currency).safeParse(form);
    if (!local.success) {
      setErrors(fieldErrors(local.error));
      return;
    }
    start(async () => {
      try {
        const res = await saveVariantAction(props.productId, editing?.id ?? null, form);
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(te(res.error));
          return;
        }
        toast.success(tc("saved"));
        setEditing(null);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  };

  const move = (id: string, direction: "up" | "down") =>
    start(async () => {
      try {
        const res = await moveVariantAction(props.productId, id, direction);
        if (!res.ok) {
          toast.error(te(res.error));
          return;
        }
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const remove = () =>
    start(async () => {
      if (!deleting) return;
      try {
        const res = await deleteVariantAction(props.productId, deleting.id);
        if (!res.ok) {
          toast.error(res.error === "invalid_state" ? t("inUse") : te(res.error));
          return;
        }
        toast.success(t("deleted"));
        setDeleting(null);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <div>
      {props.variants.length === 0 ? (
        <p className="text-sm text-muted">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {props.variants.map((v, i) => (
            <li key={v.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5", !v.isActive && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {v.name}
                  {!v.isActive ? <Badge tone="neutral">{t("inactive")}</Badge> : null}
                </p>
                <p className="flex flex-wrap gap-x-2 text-xs text-muted">
                  <span>
                    {t("price")}:{" "}
                    {v.priceMinor === null ? t("sameAsProduct") : <Money minor={v.priceMinor} currency={props.currency} locale={locale} />}
                  </span>
                  {props.canSeeCosts ? (
                    <span>
                      · {t("cost")}:{" "}
                      {v.costMinor !== null ? (
                        <Money minor={v.costMinor} currency={props.currency} locale={locale} />
                      ) : props.productCostMinor !== null ? (
                        t("sameAsProduct")
                      ) : (
                        tc("unknownCost")
                      )}
                    </span>
                  ) : null}
                  {v.sku ? <span className="num">· {v.sku}</span> : null}
                </p>
              </div>
              {props.tracked ? (
                <span
                  className={cn(
                    "num rounded-full px-2.5 py-0.5 text-xs font-medium",
                    v.stockQuantity <= 0 ? "bg-danger-soft text-danger-text" : "bg-surface-2",
                  )}
                >
                  {t("stock", { count: formatNumber(v.stockQuantity, locale) })}
                </span>
              ) : null}
              {props.canWrite ? (
                <div className="flex items-center">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("moveUp", { name: v.name })}
                    disabled={i === 0 || pending}
                    onClick={() => move(v.id, "up")}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={t("moveDown", { name: v.name })}
                    disabled={i === props.variants.length - 1 || pending}
                    onClick={() => move(v.id, "down")}
                  >
                    <ArrowDown />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={t("edit", { name: v.name })} onClick={() => openEditor(v)}>
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon" aria-label={t("delete", { name: v.name })} onClick={() => setDeleting(v)}>
                    <Trash2 />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {props.canWrite ? (
        <Button size="sm" variant="outline" className="mt-3" onClick={() => openEditor(null)}>
          <Plus />
          {t("add")}
        </Button>
      ) : null}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent title={editing?.id ? t("editTitle") : t("addTitle")} description={t("hint")} closeLabel={tc("close")}>
          <div className="flex flex-col gap-3">
            <Field label={t("name")} htmlFor="variant-name" error={err("name")}>
              <Input
                id="variant-name"
                value={form.name}
                maxLength={80}
                dir="auto"
                placeholder={t("namePlaceholder")}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("price")} htmlFor="variant-price" optional={tc("optional")} error={err("price")} hint={t("priceHint")}>
                <MoneyInput
                  id="variant-price"
                  currency={props.currency}
                  locale={locale}
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  placeholder={toDecimalString(props.productPriceMinor, props.currency)}
                />
              </Field>
              {props.canSeeCosts ? (
                <Field label={t("cost")} htmlFor="variant-cost" optional={tc("optional")} error={err("cost")} hint={t("costHint")}>
                  <MoneyInput
                    id="variant-cost"
                    currency={props.currency}
                    locale={locale}
                    value={form.cost}
                    onChange={(e) => setForm({ ...form, cost: e.target.value })}
                  />
                </Field>
              ) : null}
              <Field label={tp("form.sku")} htmlFor="variant-sku" optional={tc("optional")} error={err("sku")}>
                <Input
                  id="variant-sku"
                  value={form.sku}
                  dir="ltr"
                  className="num"
                  maxLength={60}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                />
              </Field>
              {props.tracked && props.canSetStock && !editing?.id ? (
                <Field label={tp("form.openingStock")} htmlFor="variant-stock" optional={tc("optional")} error={err("openingStock")}>
                  <Input
                    id="variant-stock"
                    inputMode="numeric"
                    dir="ltr"
                    className="num"
                    value={form.openingStock}
                    onChange={(e) => setForm({ ...form, openingStock: e.target.value })}
                  />
                </Field>
              ) : null}
            </div>
            <div className="flex min-h-11 items-center justify-between gap-3">
              <Label htmlFor="variant-active">{t("active")}</Label>
              <Switch id="variant-active" checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} />
            </div>
            {editing?.id && props.tracked ? <p className="text-xs text-muted">{tp("form.stockViaAdjust")}</p> : null}
            <Button onClick={save} loading={pending} size="lg">
              {tc("save")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("deleteTitle")}
        description={t("deleteDescription")}
        confirmLabel={tc("delete")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={remove}
      />
    </div>
  );
}
