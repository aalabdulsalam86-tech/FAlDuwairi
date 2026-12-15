"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronDown, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Checkbox, Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { createCustomerAction, updateCustomerAction } from "../actions";
import { AddressFields } from "./address-fields";
import { EMPTY_CUSTOMER, valuesToAddress, type CustomerFormValues } from "./form-values";
import { useFieldError } from "./use-field-error";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "create" | "edit";
  customerId?: string;
  initial?: CustomerFormValues;
}

/** Create or edit a customer. The form mounts fresh each time the dialog opens. */
export function CustomerFormDialog(props: Props) {
  const t = useTranslations("customers.form");
  const tc = useTranslations("common");
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent title={props.mode === "create" ? t("newTitle") : t("editTitle")} closeLabel={tc("close")} className="sm:max-w-2xl">
        <CustomerForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function CustomerForm({ mode, customerId, initial, onOpenChange }: Props) {
  const t = useTranslations("customers.form");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [values, setValues] = useState<CustomerFormValues>(initial ?? EMPTY_CUSTOMER);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicate, setDuplicate] = useState<{ id: string; name: string } | null>(null);
  const hasAddress = Object.entries(values.address).some(([k, v]) => k !== "label" && v.trim() !== "");
  const [showAddress, setShowAddress] = useState(mode === "create" ? false : hasAddress);
  const fieldError = useFieldError(errors);
  const set = <K extends keyof CustomerFormValues>(k: K, v: CustomerFormValues[K]) => setValues((s) => ({ ...s, [k]: v }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    setDuplicate(null);
    const { label: _label, ...address } = valuesToAddress(values.address);
    const raw = { ...values, address };
    start(async () => {
      try {
        const res = mode === "create" ? await createCustomerAction(raw) : await updateCustomerAction(customerId!, raw);
        if (!res.ok) {
          if (res.fieldErrors) {
            setErrors(res.fieldErrors);
            if (Object.keys(res.fieldErrors).some((k) => k.startsWith("address."))) setShowAddress(true);
          }
          if (res.error === "duplicate_phone" && typeof res.details?.customerId === "string") {
            setDuplicate({ id: res.details.customerId, name: String(res.details.customerName ?? "") });
            return;
          }
          toast.error(te(res.error));
          return;
        }
        onOpenChange(false);
        if (mode === "create") {
          toast.success(t("created"));
          const id = (res.data as { id: string }).id;
          router.push(`/app/customers/${id}`);
        } else {
          toast.success(t("saved"));
          router.refresh();
        }
      } catch {
        toast.error(te("network"));
      }
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {duplicate ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning-text">
          <TriangleAlert className="size-4 shrink-0" />
          <span className="flex-1">{t("duplicatePhone", { name: duplicate.name })}</span>
          <Link href={`/app/customers/${duplicate.id}`} onClick={() => onOpenChange(false)} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
            {t("openExisting")}
          </Link>
        </div>
      ) : null}
      <Field label={t("name")} htmlFor="customer-name" error={fieldError("name")}>
        <Input
          id="customer-name"
          value={values.name}
          maxLength={120}
          required
          autoFocus
          placeholder={t("namePlaceholder")}
          aria-invalid={Boolean(errors.name) || undefined}
          aria-describedby="customer-name-desc"
          onChange={(e) => set("name", e.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("phone")} htmlFor="customer-phone" error={fieldError("phone")} hint={t("phoneHint")} optional={tc("optional")}>
          <Input
            id="customer-phone"
            type="tel"
            inputMode="tel"
            dir="ltr"
            className="num"
            autoComplete="off"
            value={values.phone}
            aria-invalid={Boolean(errors.phone) || undefined}
            aria-describedby="customer-phone-desc"
            onChange={(e) => set("phone", e.target.value)}
          />
        </Field>
        <Field label={t("whatsapp")} htmlFor="customer-whatsapp" error={fieldError("whatsapp")} hint={t("whatsappHint")} optional={tc("optional")}>
          <Input
            id="customer-whatsapp"
            type="tel"
            inputMode="tel"
            dir="ltr"
            className="num"
            autoComplete="off"
            value={values.whatsapp}
            aria-invalid={Boolean(errors.whatsapp) || undefined}
            aria-describedby="customer-whatsapp-desc"
            onChange={(e) => set("whatsapp", e.target.value)}
          />
        </Field>
        <Field label={t("instagram")} htmlFor="customer-instagram" error={fieldError("instagram")} optional={tc("optional")}>
          <Input
            id="customer-instagram"
            dir="ltr"
            autoComplete="off"
            placeholder="@rose.kw"
            value={values.instagram}
            aria-invalid={Boolean(errors.instagram) || undefined}
            aria-describedby="customer-instagram-desc"
            onChange={(e) => set("instagram", e.target.value)}
          />
        </Field>
        <Field label={t("email")} htmlFor="customer-email" error={fieldError("email")} optional={tc("optional")}>
          <Input
            id="customer-email"
            type="email"
            dir="ltr"
            autoComplete="off"
            value={values.email}
            aria-invalid={Boolean(errors.email) || undefined}
            aria-describedby="customer-email-desc"
            onChange={(e) => set("email", e.target.value)}
          />
        </Field>
        <Field label={t("language")} htmlFor="customer-language">
          <NativeSelect
            id="customer-language"
            value={values.preferredLanguage}
            onChange={(e) => set("preferredLanguage", e.target.value === "en" ? "en" : "ar")}
          >
            <option value="ar">{t("languageAr")}</option>
            <option value="en">{t("languageEn")}</option>
          </NativeSelect>
        </Field>
        <div className="flex items-start gap-3 sm:pt-7">
          <Checkbox
            id="customer-consent"
            checked={values.marketingConsent}
            onChange={(e) => set("marketingConsent", e.target.checked)}
            aria-describedby="customer-consent-hint"
            className="mt-0.5"
          />
          <div>
            <label htmlFor="customer-consent" className="text-sm font-medium">
              {t("marketingConsent")}
            </label>
            <p id="customer-consent-hint" className="text-xs text-muted">
              {t("marketingConsentHint")}
            </p>
          </div>
        </div>
      </div>
      <Field label={t("notes")} htmlFor="customer-notes" error={fieldError("notes")} hint={t("notesHint")} optional={tc("optional")}>
        <Textarea id="customer-notes" rows={2} maxLength={2000} value={values.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>

      <div className="rounded-lg border border-border">
        <button
          type="button"
          onClick={() => setShowAddress((s) => !s)}
          aria-expanded={showAddress}
          className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-start text-sm font-medium"
        >
          <span>
            {t("defaultAddress")}
            <span className="ms-1 text-xs font-normal text-muted">({tc("optional")})</span>
          </span>
          <ChevronDown className={cn("size-4 text-muted transition-transform", showAddress && "rotate-180")} />
        </button>
        {showAddress ? (
          <div className="border-t border-border p-3">
            <p className="mb-3 text-xs text-muted">{t("addressOptional")}</p>
            <AddressFields value={values.address} onChange={(a) => set("address", a)} error={fieldError} />
          </div>
        ) : null}
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          {tc("cancel")}
        </Button>
        <Button type="submit" loading={pending}>
          {tc("save")}
        </Button>
      </div>
    </form>
  );
}
