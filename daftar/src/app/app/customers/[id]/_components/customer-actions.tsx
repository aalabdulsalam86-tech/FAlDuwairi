"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AtSign, Combine, Mail, MessageCircle, MoreHorizontal, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatPhone } from "@/lib/phone";
import { whatsappLink } from "@/lib/whatsapp";
import { deleteCustomerAction, logWhatsAppAction, mergeCustomersAction, searchCustomersAction } from "../../actions";
import { CustomerFormDialog } from "../../_components/customer-form-dialog";
import type { CustomerFormValues } from "../../_components/form-values";

interface Props {
  customer: { id: string; name: string; phone: string | null; whatsapp: string | null; instagram: string | null; email: string | null };
  formValues: CustomerFormValues;
  canWrite: boolean;
  canCreateOrder: boolean;
}

export function CustomerActions({ customer, formValues, canWrite, canCreateOrder }: Props) {
  const t = useTranslations("customers.detail");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const router = useRouter();
  const [dialog, setDialog] = useState<null | "edit" | "merge" | "delete">(null);
  const [pending, start] = useTransition();
  const chatNumber = customer.whatsapp ?? customer.phone;
  const handle = customer.instagram?.replace(/^@+/, "") ?? null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canCreateOrder ? (
        <Button asChild className="flex-1 sm:flex-none">
          <Link href={`/app/orders/new?customer=${customer.id}`}>
            <Plus />
            {t("newOrder")}
          </Link>
        </Button>
      ) : null}
      {customer.phone ? (
        <Button variant="outline" asChild>
          <a href={`tel:${customer.phone}`} aria-label={`${t("call")} ${formatPhone(customer.phone)}`}>
            <Phone />
            {t("call")}
          </a>
        </Button>
      ) : null}
      {chatNumber ? (
        <Button variant="outline" asChild>
          {/* Opens a chat only; the merchant writes and sends the message in WhatsApp. */}
          <a
            href={whatsappLink(chatNumber, "")}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void logWhatsAppAction(customer.id).catch(() => undefined)}
          >
            <MessageCircle />
            {t("whatsapp")}
          </a>
        </Button>
      ) : null}
      {handle ? (
        <Button variant="outline" asChild>
          <a href={`https://instagram.com/${encodeURIComponent(handle)}`} target="_blank" rel="noopener noreferrer">
            <AtSign />
            {t("instagram")}
          </a>
        </Button>
      ) : null}
      {customer.email ? (
        <Button variant="outline" asChild>
          <a href={`mailto:${customer.email}`}>
            <Mail />
            {t("emailAction")}
          </a>
        </Button>
      ) : null}
      {canWrite ? (
        <>
          <Button variant="outline" onClick={() => setDialog("edit")}>
            <Pencil />
            {t("edit")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label={tc("more")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setDialog("merge")}>
                <Combine />
                {t("merge")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setDialog("delete")} className="text-danger-text">
                <Trash2 />
                {t("delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <CustomerFormDialog
            open={dialog === "edit"}
            onOpenChange={(o) => setDialog(o ? "edit" : null)}
            mode="edit"
            customerId={customer.id}
            initial={formValues}
          />
          <MergeDialog open={dialog === "merge"} onOpenChange={(o) => setDialog(o ? "merge" : null)} source={customer} />
          <ConfirmDialog
            open={dialog === "delete"}
            onOpenChange={(o) => setDialog(o ? "delete" : null)}
            title={t("deleteTitle", { name: customer.name })}
            description={t("deleteDescription")}
            confirmLabel={tc("delete")}
            cancelLabel={tc("cancel")}
            destructive
            loading={pending}
            onConfirm={() =>
              start(async () => {
                try {
                  const res = await deleteCustomerAction(customer.id);
                  if (!res.ok) return void toast.error(te(res.error));
                  toast.success(t("deleted"));
                  router.push("/app/customers");
                } catch {
                  toast.error(te("network"));
                }
              })
            }
          />
        </>
      ) : null}
    </div>
  );
}

interface Match {
  id: string;
  name: string;
  phone: string | null;
  instagram: string | null;
}

function MergeDialog({ open, onOpenChange, source }: { open: boolean; onOpenChange: (o: boolean) => void; source: { id: string; name: string } }) {
  const t = useTranslations("customers.merge");
  const tc = useTranslations("common");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("title")} description={t("description", { name: source.name })} closeLabel={tc("close")}>
        <MergeForm source={source} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function MergeForm({ source, onClose }: { source: { id: string; name: string }; onClose: () => void }) {
  const t = useTranslations("customers.merge");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [target, setTarget] = useState<Match | null>(null);
  const [searched, setSearched] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const id = setTimeout(async () => {
      try {
        const res = await searchCustomersAction(q, source.id);
        if (cancelled) return;
        setMatches(res.ok ? res.data : []);
        setSearched(true);
      } catch {
        if (!cancelled) toast.error(te("network"));
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [query, source.id, te]);

  const visible = query.trim().length >= 2 ? matches : [];
  const merge = () =>
    start(async () => {
      if (!target) return;
      try {
        const res = await mergeCustomersAction(source.id, target.id);
        if (!res.ok) return void toast.error(te(res.error));
        toast.success(t("done", { orders: res.data.orders }));
        onClose();
        router.push(`/app/customers/${target.id}`);
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <div className="flex flex-col gap-3">
      <Field label={t("search")} htmlFor="merge-search">
        <Input id="merge-search" type="search" value={query} autoComplete="off" placeholder={t("searchPlaceholder")} onChange={(e) => setQuery(e.target.value)} />
      </Field>
      {visible.length > 0 ? (
        <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto" role="listbox" aria-label={t("search")}>
          {visible.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                role="option"
                aria-selected={target?.id === m.id}
                onClick={() => setTarget(m)}
                className={cn(
                  "flex min-h-11 w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-start text-sm",
                  target?.id === m.id ? "border-primary bg-primary-soft" : "border-border hover:bg-surface-2",
                )}
              >
                <span className="font-medium">{m.name}</span>
                {m.phone ? (
                  <span className="num text-xs text-muted" dir="ltr">
                    {formatPhone(m.phone)}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : searched && query.trim().length >= 2 ? (
        <p className="text-sm text-muted">{t("noMatches")}</p>
      ) : null}
      {target ? <p className="rounded-md bg-surface-2 px-3 py-2 text-sm font-medium">{t("selected", { name: target.name })}</p> : null}
      <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          {tc("cancel")}
        </Button>
        <Button type="button" variant="destructive" onClick={merge} disabled={!target} loading={pending}>
          {t("confirm")}
        </Button>
      </div>
    </div>
  );
}
