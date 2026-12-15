"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, MessageCircle, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/input";
import { whatsappLink } from "@/lib/whatsapp";
import { logMessageAction } from "../../actions";

export interface PreparedMessage {
  key: string;
  label: string;
  text: string;
}

/**
 * Click-to-chat only: the merchant previews the message, opens WhatsApp and sends it themselves.
 * We log that the link was opened or the text copied, never that the customer received anything.
 */
export function WhatsAppMenu({ orderId, phone, messages }: { orderId: string; phone: string | null; messages: PreparedMessage[] }) {
  const t = useTranslations("orders.whatsapp");
  const tc = useTranslations("common");
  const [current, setCurrent] = useState<PreparedMessage | null>(null);
  const [text, setText] = useState("");

  const log = (action: "link_opened" | "copied") => {
    if (!current) return;
    void logMessageAction(orderId, current.key, action).catch(() => undefined);
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <MessageCircle />
            {t("button")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuLabel>{t("chooseTemplate")}</DropdownMenuLabel>
          {messages.map((m) => (
            <DropdownMenuItem
              key={m.key}
              onSelect={() => {
                setCurrent(m);
                setText(m.text);
              }}
            >
              {m.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={current !== null} onOpenChange={(o) => !o && setCurrent(null)}>
        <DialogContent title={current?.label ?? ""} description={phone ? t("previewHint") : t("noPhone")} closeLabel={tc("close")}>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} dir="auto" aria-label={t("message")} />
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Button asChild className="flex-1">
              <a href={whatsappLink(phone, text)} target="_blank" rel="noopener noreferrer" onClick={() => log("link_opened")}>
                <ExternalLink />
                {t("open")}
              </a>
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text);
                  toast.success(tc("copied"));
                  log("copied");
                } catch {
                  toast.error(t("copyFailed"));
                }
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
