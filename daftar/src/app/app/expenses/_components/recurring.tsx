"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { MoreHorizontal, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MoneyInput } from "@/components/app/money-input";
import { PAYMENT_METHODS } from "@/lib/finance";
import { EXPENSE_FREQUENCIES, type ExpenseFrequency, type ExpenseKind } from "@/lib/validation/expense";
import { createRecurringAction, deleteRecurringAction, setRecurringActiveAction, updateRecurringAction } from "../actions";
import { categoryName, type CategoryOption } from "./expense-form-dialog";

export interface RecurringFormValues {
  id?: string;
  amount: string;
  description: string;
  categoryId: string;
  supplier: string;
  paymentMethod: string;
  frequency: ExpenseFrequency;
  nextRunOn: string;
  isActive: boolean;
}

interface Shared {
  categories: CategoryOption[];
  currency: string;
  today: string;
}

export function AddRecurringButton(shared: Shared) {
  const t = useTranslations("expenses.recurring");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        {t("add")}
      </Button>
      <RecurringFormDialog open={open} onOpenChange={setOpen} {...shared} />
    </>
  );
}

/** `entitled` = the plan includes recurring expenses; without it only pausing and deleting are offered. */
export function RecurringRowActions({ item, entitled, ...shared }: Shared & { item: RecurringFormValues & { id: string }; entitled: boolean }) {
  const t = useTranslations("expenses.recurring");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pending, start] = useTransition();

  const toggle = () =>
    start(async () => {
      try {
        const res = await setRecurringActiveAction(item.id, !item.isActive);
        if (!res.ok) return void toast.error(te(res.error));
        toast.success(item.isActive ? t("pausedToast") : t("resumedToast"));
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("actions")} disabled={pending}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {entitled ? (
            <DropdownMenuItem onSelect={() => setEditing(true)}>
              <Pencil />
              {t("edit")}
            </DropdownMenuItem>
          ) : null}
          {entitled || item.isActive ? (
            <DropdownMenuItem onSelect={toggle}>
              {item.isActive ? <Pause /> : <Play />}
              {item.isActive ? t("pause") : t("resume")}
            </DropdownMenuItem>
          ) : null}
          {entitled || item.isActive ? <DropdownMenuSeparator /> : null}
          <DropdownMenuItem onSelect={() => setDeleting(true)} className="text-danger-text">
            <Trash2 />
            {t("delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {entitled ? <RecurringFormDialog open={editing} onOpenChange={setEditing} initial={item} {...shared} /> : null}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t("deleteTitle")}
        description={t("deleteDescription")}
        confirmLabel={t("delete")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={() =>
          start(async () => {
            try {
              const res = await deleteRecurringAction(item.id);
              if (!res.ok) return void toast.error(te(res.error));
              toast.success(t("deleted"));
              setDeleting(false);
              router.refresh();
            } catch {
              toast.error(te("network"));
            }
          })
        }
      />
    </>
  );
}

function RecurringFormDialog({
  open,
  onOpenChange,
  initial,
  ...shared
}: Shared & { open: boolean; onOpenChange: (open: boolean) => void; initial?: RecurringFormValues }) {
  const t = useTranslations("expenses.recurring");
  const tc = useTranslations("common");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={initial?.id ? t("editTitle") : t("addTitle")} description={t("autoNote")} closeLabel={tc("close")}>
        <RecurringForm initial={initial} {...shared} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function RecurringForm({ initial, categories, currency, today, onDone }: Shared & { initial?: RecurringFormValues; onDone: () => void }) {
  const t = useTranslations("expenses");
  const ts = useTranslations("statuses");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState<RecurringFormValues>(
    () =>
      initial ?? {
        amount: "",
        description: "",
        categoryId: "",
        supplier: "",
        paymentMethod: "",
        frequency: "monthly",
        nextRunOn: today,
        isActive: true,
      },
  );
  const set = <K extends keyof RecurringFormValues>(k: K, v: RecurringFormValues[K]) => setForm((f) => ({ ...f, [k]: v }));
  const err = (k: string) => (errors[k] ? (te.has(errors[k] as never) ? te(errors[k] as never) : te("validation")) : null);
  const visible = categories.filter((c) => !c.isArchived || c.id === form.categoryId);
  const selected = categories.find((c) => c.id === form.categoryId);
  const kinds: ExpenseKind[] = ["operating", "stock"];

  const submit = () =>
    start(async () => {
      setErrors({});
      const { id, ...payload } = form;
      try {
        const res = id ? await updateRecurringAction(id, payload) : await createRecurringAction(payload);
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(te(res.error));
          return;
        }
        toast.success(t("recurring.saved"));
        onDone();
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Field label={t("recurring.description")} htmlFor="rec-desc" error={err("description")}>
        <Input
          id="rec-desc"
          dir="auto"
          value={form.description}
          maxLength={200}
          placeholder={t("recurring.descriptionPlaceholder")}
          onChange={(e) => set("description", e.target.value)}
          aria-invalid={Boolean(errors.description) || undefined}
          aria-describedby="rec-desc-desc"
          required
        />
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("form.amount")} htmlFor="rec-amount" error={err("amount")}>
          <MoneyInput
            id="rec-amount"
            currency={currency}
            locale={locale}
            value={form.amount}
            onChange={(e) => set("amount", e.target.value)}
            aria-invalid={Boolean(errors.amount) || undefined}
            aria-describedby="rec-amount-desc"
            required
          />
        </Field>
        <Field label={t("recurring.frequency")} htmlFor="rec-freq" error={err("frequency")}>
          <NativeSelect id="rec-freq" value={form.frequency} onChange={(e) => set("frequency", e.target.value as ExpenseFrequency)}>
            {EXPENSE_FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {t(`recurring.freq.${f}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field label={t("recurring.nextRun")} htmlFor="rec-next" error={err("nextRunOn")} hint={t("recurring.nextRunHint")}>
        <Input
          id="rec-next"
          type="date"
          dir="ltr"
          className="num"
          value={form.nextRunOn}
          onChange={(e) => set("nextRunOn", e.target.value)}
          aria-invalid={Boolean(errors.nextRunOn) || undefined}
          aria-describedby="rec-next-desc"
          required
        />
      </Field>
      <Field label={t("form.category")} htmlFor="rec-cat" error={err("categoryId")} hint={selected?.kind === "stock" ? t("stockHint") : undefined}>
        <NativeSelect
          id="rec-cat"
          value={form.categoryId}
          onChange={(e) => set("categoryId", e.target.value)}
          aria-invalid={Boolean(errors.categoryId) || undefined}
          aria-describedby="rec-cat-desc"
          required
        >
          <option value="">{t("form.chooseCategory")}</option>
          {kinds.map((kind) => (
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
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("form.supplier")} htmlFor="rec-supplier" optional={tc("optional")} error={err("supplier")}>
          <Input id="rec-supplier" dir="auto" value={form.supplier} maxLength={120} onChange={(e) => set("supplier", e.target.value)} />
        </Field>
        <Field label={t("form.method")} htmlFor="rec-method" error={err("paymentMethod")}>
          <NativeSelect id="rec-method" value={form.paymentMethod} onChange={(e) => set("paymentMethod", e.target.value)}>
            <option value="">{t("form.notRecorded")}</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {ts(`method.${m}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <label htmlFor="rec-active" className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">
        {t("recurring.active")}
        <Switch id="rec-active" checked={form.isActive} onCheckedChange={(v) => set("isActive", v)} />
      </label>
      <Button type="submit" loading={pending} size="lg">
        {tc("save")}
      </Button>
    </form>
  );
}
