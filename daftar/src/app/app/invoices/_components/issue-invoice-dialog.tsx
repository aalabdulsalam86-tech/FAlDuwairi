"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { FilePlus2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { Money } from "@/components/app/money";
import { formatDate } from "@/lib/format";
import { issueInvoiceAction, searchInvoiceableOrdersAction } from "../actions";

interface OrderOption {
  id: string;
  orderNumber: string;
  customerName: string | null;
  orderDate: string;
  totalMinor: number;
  invoiceId: string | null;
}

/** "Issue invoice" from the invoices list: pick an order (search by number or customer). Opens with ?new=1. */
export function IssueInvoiceDialog({ currency, initialOpen }: { currency: string; initialOpen: boolean }) {
  const t = useTranslations("invoices");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [open, setOpen] = useState(initialOpen);
  const [query, setQuery] = useState("");
  const [orders, setOrders] = useState<OrderOption[] | null>(null);
  const [issuing, setIssuing] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await searchInvoiceableOrdersAction(query);
        if (cancelled) return;
        if (res.ok) setOrders(res.data);
        else toast.error(te(res.error));
      } catch {
        if (!cancelled) toast.error(te("network"));
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, te]);

  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (!o && params.get("new")) {
      const next = new URLSearchParams(params);
      next.delete("new");
      router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
    }
  };

  const issue = (orderId: string) => {
    setIssuing(orderId);
    start(async () => {
      try {
        const res = await issueInvoiceAction(orderId);
        if (res.ok) {
          toast.success(t("issued", { number: res.data.invoiceNumber }));
          router.push(`/app/invoices/${res.data.id}`);
          return;
        }
        const existing = res.details?.invoiceId;
        if (res.error === "conflict" && typeof existing === "string") return router.push(`/app/invoices/${existing}`);
        toast.error(te(res.error));
      } catch {
        toast.error(te("network"));
      } finally {
        setIssuing(null);
      }
    });
  };

  return (
    <>
      <Button type="button" onClick={() => onOpenChange(true)}>
        <FilePlus2 />
        {t("issue")}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent title={t("picker.title")} description={t("picker.description")} closeLabel={tc("close")}>
          <Label htmlFor="invoice-order-search" className="sr-only">
            {t("picker.searchPlaceholder")}
          </Label>
          <div className="relative">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input
              id="invoice-order-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("picker.searchPlaceholder")}
              className="ps-9"
              autoComplete="off"
            />
          </div>
          <ul className="mt-3 flex max-h-[50dvh] flex-col divide-y divide-border overflow-y-auto" aria-busy={orders === null}>
            {orders === null ? (
              <li className="py-6 text-center text-sm text-muted">{tc("loading")}</li>
            ) : orders.length === 0 ? (
              <li className="py-6 text-center text-sm text-muted">{t("picker.empty")}</li>
            ) : (
              orders.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0 text-sm">
                    <p className="num font-medium">{o.orderNumber}</p>
                    <p className="truncate text-muted">
                      {o.customerName ?? tc("walkIn")} · <span className="num">{formatDate(o.orderDate, locale)}</span> ·{" "}
                      <Money minor={o.totalMinor} currency={currency} locale={locale} />
                    </p>
                    {o.invoiceId ? <p className="text-xs text-muted">{t("picker.hasInvoice")}</p> : null}
                  </div>
                  {o.invoiceId ? (
                    <Button variant="outline" size="sm" className="min-h-11" asChild>
                      <Link href={`/app/invoices/${o.invoiceId}`}>{t("picker.open")}</Link>
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      className="min-h-11"
                      onClick={() => issue(o.id)}
                      loading={pending && issuing === o.id}
                      disabled={pending}
                    >
                      {t("picker.issue")}
                    </Button>
                  )}
                </li>
              ))
            )}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
