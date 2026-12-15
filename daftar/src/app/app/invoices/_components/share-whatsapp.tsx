"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, ExternalLink, MessageCircle } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/input";
import { whatsappLink } from "@/lib/whatsapp";
import { LINK_PLACEHOLDER } from "@/lib/validation/invoice";
import { logMessageAction } from "@/app/app/orders/actions";
import { ensurePublicLinkAction } from "../actions";
import { copyText } from "./public-link-panel";

/**
 * Click-to-chat share: the message (already in the customer's language) is previewed and editable, then the
 * merchant opens WhatsApp and sends it. When the text needs the customer link, the link is created first.
 * Only "link opened" / "copied" is logged, never delivery.
 */
export function ShareWhatsApp({
  label,
  title,
  phone,
  text,
  link,
  log,
  variant = "outline",
  className,
}: {
  label: string;
  title: string;
  phone: string | null;
  text: string;
  link?: { type: "invoice" | "order" | "quotation"; resourceId: string; url: string | null; canCreate: boolean };
  log?: { orderId: string | null; templateKey: string };
  variant?: ButtonProps["variant"];
  className?: string;
}) {
  const t = useTranslations("orders.whatsapp");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  const needsLink = text.includes(LINK_PLACEHOLDER);

  const record = (action: "link_opened" | "copied") => {
    if (log) void logMessageAction(log.orderId, log.templateKey, action).catch(() => undefined);
  };

  const prepare = () =>
    start(async () => {
      let url = link?.url ?? null;
      if (needsLink && !url && link?.canCreate) {
        try {
          const res = await ensurePublicLinkAction(link.type, link.resourceId);
          if (!res.ok) return void toast.error(te(res.error));
          url = res.data.url;
          router.refresh();
        } catch {
          return void toast.error(te("network"));
        }
      }
      // Without a link (no permission to create one) the line holding it is dropped.
      const filled = url
        ? text.replaceAll(LINK_PLACEHOLDER, url)
        : text
            .split("\n")
            .filter((l) => !l.includes(LINK_PLACEHOLDER))
            .join("\n")
            .replace(/\n{3,}/g, "\n\n")
            .trim();
      setMessage(filled);
      setOpen(true);
    });

  if (needsLink && !link?.url && !link?.canCreate && !text.replaceAll(LINK_PLACEHOLDER, "").trim()) return null;

  return (
    <>
      <Button type="button" variant={variant} className={className} onClick={prepare} loading={pending}>
        <MessageCircle />
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={title} description={phone ? t("previewHint") : t("noPhone")} closeLabel={tc("close")}>
          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={9} dir="auto" aria-label={t("message")} />
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Button asChild className="flex-1">
              <a href={whatsappLink(phone, message)} target="_blank" rel="noopener noreferrer" onClick={() => record("link_opened")}>
                <ExternalLink />
                {t("open")}
              </a>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                if (await copyText(message)) {
                  toast.success(tc("copied"));
                  record("copied");
                } else toast.error(t("copyFailed"));
              }}
            >
              <Copy />
              {tc("copy")}
            </Button>
          </div>
          <p className="mt-3 text-xs text-muted">{t("disclaimer")}</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
