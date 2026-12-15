"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { FileText, Paperclip, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/app/money-input";
import { PAYMENT_METHODS } from "@/lib/finance";
import { formatDate } from "@/lib/format";
import { isReceiptMime, RECEIPT_MAX_BYTES, type ExpenseKind } from "@/lib/validation/expense";
import { cn } from "@/lib/utils";
import {
  createCategoryAction,
  createExpenseAction,
  prepareReceiptUploadAction,
  searchOrdersForExpenseAction,
  updateExpenseAction,
} from "../actions";

export interface CategoryOption {
  id: string;
  nameAr: string;
  nameEn: string;
  kind: ExpenseKind;
  isArchived: boolean;
}

export interface ExpenseFormValues {
  id?: string;
  amount: string;
  spentOn: string;
  categoryId: string;
  description: string;
  supplier: string;
  paymentMethod: string;
  orderId: string | null;
  orderNumber: string | null;
  notes: string;
  hasReceipt: boolean;
}

type Receipt = { mode: "keep" } | { mode: "none" } | { mode: "new"; path: string; name: string };

const NEW_CATEGORY = "__new__";

export function categoryName(c: Pick<CategoryOption, "nameAr" | "nameEn">, locale: string): string {
  return locale === "ar" ? c.nameAr : c.nameEn;
}

/** Browsers often give HEIC photos no type; fall back to the extension (the server checks the bytes anyway). */
function receiptType(file: File): string {
  if (file.type) return file.type;
  return /\.hei[cf]$/i.test(file.name) ? "image/heic" : "";
}

interface FormProps {
  initial?: ExpenseFormValues;
  categories: CategoryOption[];
  currency: string;
  today: string;
  receiptsEnabled: boolean;
}

/** The dialog content mounts on open, so every opening starts with a fresh form and idempotency key. */
export function ExpenseFormDialog({ open, onOpenChange, ...props }: FormProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("expenses.form");
  const tc = useTranslations("common");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={props.initial?.id ? t("editTitle") : t("addTitle")} closeLabel={tc("close")}>
        <ExpenseForm {...props} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ExpenseForm({ initial, categories: initialCategories, currency, today, receiptsEnabled, onDone }: FormProps & { onDone: () => void }) {
  const t = useTranslations("expenses");
  const ts = useTranslations("statuses");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [categories, setCategories] = useState(initialCategories);
  const [form, setForm] = useState<ExpenseFormValues>(() => initial ?? blank(today));
  const [receipt, setReceipt] = useState<Receipt>({ mode: initial?.hasReceipt ? "keep" : "none" });
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [requestId] = useState(() => crypto.randomUUID());
  const [newCategory, setNewCategory] = useState<{ nameAr: string; nameEn: string; kind: ExpenseKind } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof ExpenseFormValues>(k: K, v: ExpenseFormValues[K]) => setForm((f) => ({ ...f, [k]: v }));
  const err = (k: string) => (errors[k] ? (te.has(errors[k] as never) ? te(errors[k] as never) : te("validation")) : null);
  const selected = categories.find((c) => c.id === form.categoryId);
  const visible = categories.filter((c) => !c.isArchived || c.id === form.categoryId);

  const upload = async (file: File) => {
    const type = receiptType(file);
    setErrors((e) => ({ ...e, receiptPath: "" }));
    if (!isReceiptMime(type)) return toast.error(t("form.receiptType"));
    if (file.size > RECEIPT_MAX_BYTES) return toast.error(t("form.receiptTooLarge"));
    setUploading(true);
    try {
      const res = await prepareReceiptUploadAction({ type, size: file.size });
      if (!res.ok) return void toast.error(te(res.error));
      const put = await fetch(res.data.signedUrl, {
        method: "PUT",
        body: file,
        headers: { "content-type": type, "x-upsert": "false", "cache-control": "max-age=3600" },
      });
      if (!put.ok) return void toast.error(t("form.receiptFailed"));
      setReceipt({ mode: "new", path: res.data.path, name: file.name });
      toast.success(t("form.receiptAttached"));
    } catch {
      toast.error(t("form.receiptFailed"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const addCategory = () =>
    start(async () => {
      if (!newCategory) return;
      try {
        const res = await createCategoryAction(newCategory);
        if (!res.ok) {
          const taken = res.fieldErrors?.nameAr === "conflict";
          toast.error(taken ? t("categories.nameTaken") : te(res.error));
          return;
        }
        const c = res.data;
        setCategories((list) => [...list, { id: c.id, nameAr: c.nameAr, nameEn: c.nameEn, kind: c.kind, isArchived: false }]);
        set("categoryId", c.id);
        setNewCategory(null);
        toast.success(t("categories.created"));
      } catch {
        toast.error(te("network"));
      }
    });

  const submit = () =>
    start(async () => {
      setErrors({});
      const payload = {
        clientRequestId: form.id ? null : requestId,
        amount: form.amount,
        spentOn: form.spentOn,
        categoryId: form.categoryId,
        description: form.description,
        supplier: form.supplier,
        paymentMethod: form.paymentMethod,
        orderId: form.orderId,
        notes: form.notes,
        ...(receipt.mode === "keep" ? {} : { receiptPath: receipt.mode === "new" ? receipt.path : null }),
      };
      try {
        const res = form.id ? await updateExpenseAction(form.id, payload) : await createExpenseAction(payload);
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          if (res.fieldErrors?.receiptPath) {
            setReceipt({ mode: "none" });
            toast.error(t("form.receiptInvalid"));
          } else toast.error(te(res.error));
          return;
        }
        toast.success(form.id ? t("form.updated") : t("form.saved"));
        onDone();
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const kindGroups: ExpenseKind[] = ["operating", "stock"];

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("form.amount")} htmlFor="exp-amount" error={err("amount")}>
          <MoneyInput
            id="exp-amount"
            currency={currency}
            locale={locale}
            value={form.amount}
            onChange={(e) => set("amount", e.target.value)}
            aria-invalid={Boolean(errors.amount) || undefined}
            aria-describedby="exp-amount-desc"
            required
          />
        </Field>
        <Field label={t("form.date")} htmlFor="exp-date" error={err("spentOn")}>
          <Input
            id="exp-date"
            type="date"
            dir="ltr"
            className="num"
            value={form.spentOn}
            onChange={(e) => set("spentOn", e.target.value)}
            aria-invalid={Boolean(errors.spentOn) || undefined}
            aria-describedby="exp-date-desc"
            required
          />
        </Field>
      </div>

      <Field
        label={t("form.category")}
        htmlFor="exp-category"
        error={err("categoryId")}
        hint={selected?.kind === "stock" ? t("stockHint") : undefined}
      >
        <NativeSelect
          id="exp-category"
          value={newCategory ? NEW_CATEGORY : form.categoryId}
          onChange={(e) => {
            if (e.target.value === NEW_CATEGORY) setNewCategory({ nameAr: "", nameEn: "", kind: "operating" });
            else {
              setNewCategory(null);
              set("categoryId", e.target.value);
            }
          }}
          aria-invalid={Boolean(errors.categoryId) || undefined}
          aria-describedby="exp-category-desc"
          required
        >
          <option value="">{t("form.chooseCategory")}</option>
          {kindGroups.map((kind) => (
            <optgroup key={kind} label={kind === "stock" ? `${t("kind.stock")} · ${t("stockBadge")}` : t("kind.operating")}>
              {visible
                .filter((c) => c.kind === kind)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryName(c, locale)}
                  </option>
                ))}
            </optgroup>
          ))}
          <option value={NEW_CATEGORY}>+ {t("form.newCategory")}</option>
        </NativeSelect>
      </Field>

      {newCategory ? (
        <fieldset className="flex flex-col gap-3 rounded-md border border-border bg-surface-2/60 p-3">
          <legend className="px-1 text-sm font-medium">{t("form.newCategory")}</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t("categories.nameAr")} htmlFor="cat-name-ar">
              <Input id="cat-name-ar" dir="rtl" value={newCategory.nameAr} maxLength={60} onChange={(e) => setNewCategory({ ...newCategory, nameAr: e.target.value })} />
            </Field>
            <Field label={t("categories.nameEn")} htmlFor="cat-name-en" optional={tc("optional")}>
              <Input id="cat-name-en" dir="ltr" value={newCategory.nameEn} maxLength={60} onChange={(e) => setNewCategory({ ...newCategory, nameEn: e.target.value })} />
            </Field>
          </div>
          <Field label={t("categories.kind")} htmlFor="cat-kind">
            <NativeSelect id="cat-kind" value={newCategory.kind} onChange={(e) => setNewCategory({ ...newCategory, kind: e.target.value as ExpenseKind })}>
              <option value="operating">{t("categories.kindOperating")}</option>
              <option value="stock">{t("categories.kindStock")}</option>
            </NativeSelect>
          </Field>
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={addCategory} loading={pending} disabled={!newCategory.nameAr.trim()}>
              <Plus />
              {t("categories.add")}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setNewCategory(null)}>
              {tc("cancel")}
            </Button>
          </div>
        </fieldset>
      ) : null}

      <Field label={t("form.description")} htmlFor="exp-desc" optional={tc("optional")} error={err("description")}>
        <Input id="exp-desc" dir="auto" value={form.description} maxLength={300} placeholder={t("form.descriptionPlaceholder")} onChange={(e) => set("description", e.target.value)} />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("form.supplier")} htmlFor="exp-supplier" optional={tc("optional")} error={err("supplier")}>
          <Input id="exp-supplier" dir="auto" value={form.supplier} maxLength={120} onChange={(e) => set("supplier", e.target.value)} />
        </Field>
        <Field label={t("form.method")} htmlFor="exp-method" error={err("paymentMethod")}>
          <NativeSelect id="exp-method" value={form.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value)}>
            <option value="">{t("form.notRecorded")}</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {ts(`method.${m}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <OrderPicker
        value={form.orderId ? { id: form.orderId, label: form.orderNumber ?? "" } : null}
        onChange={(o) => setForm((f) => ({ ...f, orderId: o?.id ?? null, orderNumber: o?.label ?? null }))}
        error={err("orderId")}
      />

      <Field label={t("form.notes")} htmlFor="exp-notes" optional={tc("optional")} error={err("notes")}>
        <Textarea id="exp-notes" rows={2} value={form.notes} maxLength={1000} onChange={(e) => set("notes", e.target.value)} />
      </Field>

      {receiptsEnabled ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium" id="exp-receipt-label">
            {t("form.receipt")} <span className="text-xs font-normal text-muted">({tc("optional")})</span>
          </span>
          {receipt.mode === "none" ? (
            <>
              <input
                ref={fileRef}
                id="exp-receipt"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,.heic,.heif,application/pdf"
                className="sr-only"
                aria-labelledby="exp-receipt-label"
                aria-describedby="exp-receipt-desc"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void upload(file);
                }}
              />
              <Button type="button" variant="outline" className="self-start" loading={uploading} onClick={() => fileRef.current?.click()}>
                <Paperclip />
                {uploading ? t("form.uploading") : t("form.attachReceipt")}
              </Button>
              <p id="exp-receipt-desc" className="text-xs text-muted">
                {t("form.receiptHint")}
              </p>
            </>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                <FileText className="size-4 shrink-0 text-muted" />
                <span className="truncate" dir="auto">
                  {receipt.mode === "new" ? receipt.name : t("form.currentReceipt")}
                </span>
              </span>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("form.removeReceipt")} onClick={() => setReceipt({ mode: "none" })}>
                <Trash2 />
              </Button>
            </div>
          )}
        </div>
      ) : null}

      <Button type="submit" loading={pending} disabled={uploading} size="lg">
        {tc("save")}
      </Button>
    </form>
  );
}

function blank(today: string): ExpenseFormValues {
  return {
    amount: "",
    spentOn: today,
    categoryId: "",
    description: "",
    supplier: "",
    paymentMethod: "",
    orderId: null,
    orderNumber: null,
    notes: "",
    hasReceipt: false,
  };
}

interface OrderHit {
  id: string;
  orderNumber: string;
  customerName: string | null;
  orderDate: string;
}

/** Optional link to one order: type a number or customer name, pick a result. */
function OrderPicker({
  value,
  onChange,
  error,
}: {
  value: { id: string; label: string } | null;
  onChange: (v: { id: string; label: string } | null) => void;
  error: string | null;
}) {
  const t = useTranslations("expenses.form");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; hits: OrderHit[] } | null>(null);
  const searchable = !value && query.trim().length >= 2;
  // Results only show for the text they were found for.
  const hits = searchable && found?.query === query ? found.hits : null;

  useEffect(() => {
    if (!searchable) return;
    let cancelled = false;
    const id = setTimeout(async () => {
      try {
        const res = await searchOrdersForExpenseAction(query);
        if (cancelled) return;
        if (res.ok) setFound({ query, hits: res.data });
        else toast.error(te(res.error));
      } catch {
        if (!cancelled) toast.error(te("network"));
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, searchable, te]);

  return (
    <Field label={t("order")} htmlFor="exp-order" optional={tc("optional")} hint={value ? undefined : t("orderHint")} error={error}>
      {value ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5">
          <span id="exp-order" className="num text-sm font-medium">
            {value.label}
          </span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("removeOrder")} onClick={() => onChange(null)}>
            <X />
          </Button>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input
            id="exp-order"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("orderSearch")}
            className="ps-9"
            autoComplete="off"
            aria-describedby="exp-order-desc"
          />
          {hits ? (
            <ul className={cn("mt-1 flex max-h-52 flex-col overflow-y-auto rounded-md border border-border bg-surface", hits.length === 0 && "p-3")}>
              {hits.length === 0 ? <li className="text-sm text-muted">{t("noOrders")}</li> : null}
              {hits.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-start text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => {
                      onChange({ id: o.id, label: o.orderNumber });
                      setQuery("");
                    }}
                  >
                    <span className="num font-medium">{o.orderNumber}</span>
                    <span className="truncate text-muted">
                      {o.customerName ?? ""} · {formatDate(o.orderDate, locale, { style: "short" })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </Field>
  );
}
