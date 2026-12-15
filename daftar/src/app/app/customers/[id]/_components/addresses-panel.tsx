"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { MapPin, MoreHorizontal, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Checkbox } from "@/components/ui/input";
import { formatAddress, mapsLink } from "@/lib/kuwait/areas";
import type { CustomerAddress } from "@/server/services/customers";
import { deleteAddressAction, saveAddressAction, setDefaultAddressAction } from "../../actions";
import { AddressFields } from "../../_components/address-fields";
import { addressToValues, EMPTY_ADDRESS, valuesToAddress, type AddressValues } from "../../_components/form-values";
import { useFieldError } from "../../_components/use-field-error";

export function AddressesPanel({ customerId, addresses, canWrite }: { customerId: string; addresses: CustomerAddress[]; canWrite: boolean }) {
  const t = useTranslations("customers.detail");
  const ts = useTranslations("statuses");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [editing, setEditing] = useState<CustomerAddress | "new" | null>(null);
  const [deleting, setDeleting] = useState<CustomerAddress | null>(null);
  const [pending, start] = useTransition();

  const call = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    start(async () => {
      try {
        const res = await fn();
        if (!res.ok) return void toast.error(te((res.error ?? "unknown") as "unknown"));
        toast.success(success);
        after?.();
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <div className="flex flex-col gap-3">
      {addresses.length === 0 ? <p className="text-sm text-muted">{t("noAddresses")}</p> : null}
      <ul className="flex flex-col gap-2">
        {addresses.map((a) => {
          const maps = mapsLink(a, locale);
          return (
            <li key={a.id} className="rounded-md border border-border p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 font-medium">
                    {a.label ?? (a.governorate ? ts(`governorate.${a.governorate}` as never) : t("addresses"))}
                    {a.isDefault ? <Badge tone="primary">{t("default")}</Badge> : null}
                  </p>
                  <p className="mt-0.5 text-muted">
                    {a.label && a.governorate ? `${ts(`governorate.${a.governorate}` as never)} — ` : ""}
                    {formatAddress(a, locale)}
                  </p>
                  {a.instructions ? <p className="mt-0.5 text-xs text-muted">{a.instructions}</p> : null}
                  {maps ? (
                    <a href={maps} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center gap-1 font-medium text-primary hover:underline">
                      <MapPin className="size-4" />
                      {t("openMaps")}
                    </a>
                  ) : null}
                </div>
                {canWrite ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`${tc("actions")}: ${a.label ?? formatAddress(a, locale)}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setEditing(a)}>
                        <Pencil />
                        {t("editAddress")}
                      </DropdownMenuItem>
                      {!a.isDefault ? (
                        <DropdownMenuItem onSelect={() => call(() => setDefaultAddressAction(customerId, a.id), tc("saved"))}>
                          <Star />
                          {t("setDefault")}
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setDeleting(a)} className="text-danger-text">
                        <Trash2 />
                        {t("deleteAddress")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {canWrite ? (
        <Button variant="outline" onClick={() => setEditing("new")} className="self-start">
          <Plus />
          {t("addAddress")}
        </Button>
      ) : null}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent title={editing === "new" ? t("addAddress") : t("editAddress")} closeLabel={tc("close")} className="sm:max-w-2xl">
          {editing !== null ? (
            <AddressForm
              customerId={customerId}
              address={editing === "new" ? null : editing}
              isOnly={addresses.length === 0}
              onDone={() => setEditing(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t("deleteAddressTitle")}
        description={t("deleteAddressDescription")}
        confirmLabel={tc("delete")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={() => deleting && call(() => deleteAddressAction(customerId, deleting.id), t("addressDeleted"), () => setDeleting(null))}
      />
    </div>
  );
}

function AddressForm({ customerId, address, isOnly, onDone }: { customerId: string; address: CustomerAddress | null; isOnly: boolean; onDone: () => void }) {
  const t = useTranslations("customers.detail");
  const ta = useTranslations("customers.address");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [values, setValues] = useState<AddressValues>(address ? addressToValues(address, locale) : EMPTY_ADDRESS);
  const [isDefault, setIsDefault] = useState(address ? address.isDefault : isOnly);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const fe = useFieldError(errors);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    start(async () => {
      try {
        const res = await saveAddressAction(customerId, address?.id ?? null, { ...valuesToAddress(values), isDefault });
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(te(res.error));
          return;
        }
        toast.success(t("addressSaved"));
        onDone();
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <AddressFields value={values} onChange={setValues} error={(path) => fe(path.replace(/^address\./, ""))} prefix="saved-address" withLabel />
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <Checkbox checked={isDefault} disabled={Boolean(address?.isDefault)} onChange={(e) => setIsDefault(e.target.checked)} />
        {ta("makeDefault")}
      </label>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onDone}>
          {tc("cancel")}
        </Button>
        <Button type="submit" loading={pending}>
          {tc("save")}
        </Button>
      </div>
    </form>
  );
}
