"use client";

import { useCallback, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { FilePlus2, FileText, MapPinned } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { issueInvoiceAction, listPublicLinksAction } from "../actions";
import { PublicLinkPanel, type LinkRowView } from "./public-link-panel";
import { ShareWhatsApp } from "./share-whatsapp";

/** Order page buttons: issue / view invoice, and the customer's tracking link (create, copy, WhatsApp, turn off). */
export function OrderDocumentActions({
  orderId,
  invoiceId,
  canIssue,
  tracking,
}: {
  orderId: string;
  invoiceId: string | null;
  canIssue: boolean;
  tracking: { text: string; phone: string | null; timezone: string } | null;
}) {
  const t = useTranslations("invoices");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState<LinkRowView[] | null>(null);

  const issue = () =>
    start(async () => {
      try {
        const res = await issueInvoiceAction(orderId);
        if (res.ok) {
          toast.success(t("issued", { number: res.data.invoiceNumber }));
          return router.push(`/app/invoices/${res.data.id}`);
        }
        const existing = res.details?.invoiceId;
        if (res.error === "conflict" && typeof existing === "string") return router.push(`/app/invoices/${existing}`);
        toast.error(te(res.error));
      } catch {
        toast.error(te("network"));
      }
    });

  const loadLinks = useCallback(async () => {
    try {
      const res = await listPublicLinksAction("order", orderId);
      if (res.ok) setLinks(res.data);
      else toast.error(te(res.error));
    } catch {
      toast.error(te("network"));
    }
  }, [orderId, te]);

  const current = links?.find((l) => l.url)?.url ?? null;

  return (
    <>
      {invoiceId ? (
        <Button variant="outline" asChild>
          <Link href={`/app/invoices/${invoiceId}`}>
            <FileText />
            {t("order.view")}
          </Link>
        </Button>
      ) : canIssue ? (
        <Button type="button" variant="outline" onClick={issue} loading={pending}>
          <FilePlus2 />
          {t("order.issue")}
        </Button>
      ) : null}

      {tracking ? (
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setOpen(true);
              void loadLinks();
            }}
          >
            <MapPinned />
            {t("order.shareTracking")}
          </Button>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent title={t("order.trackingTitle")} description={t("order.trackingDescription")} closeLabel={tc("close")}>
              {links === null ? (
                <p className="py-6 text-center text-sm text-muted">{tc("loading")}</p>
              ) : (
                <div className="flex flex-col gap-4">
                  <PublicLinkPanel
                    type="order"
                    resourceId={orderId}
                    links={links}
                    canManage
                    timezone={tracking.timezone}
                    idPrefix="tracking"
                    onChange={() => void loadLinks()}
                  />
                  <ShareWhatsApp
                    key={current ?? "none"}
                    label={t("order.sendWhatsapp")}
                    title={t("order.trackingTitle")}
                    phone={tracking.phone}
                    text={tracking.text}
                    link={{ type: "order", resourceId: orderId, url: current, canCreate: true }}
                    variant="primary"
                    className="w-full"
                  />
                </div>
              )}
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </>
  );
}
