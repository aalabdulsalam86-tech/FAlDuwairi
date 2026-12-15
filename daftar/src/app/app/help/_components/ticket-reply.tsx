"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { closeTicketAction, replyTicketAction } from "../actions";

export function TicketReply({ ticketId, closed }: { ticketId: string; closed: boolean }) {
  const t = useTranslations("help.tickets");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [pending, start] = useTransition();
  const [closing, startClose] = useTransition();

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      try {
        const res = await replyTicketAction(ticketId, { body });
        if (!res.ok) {
          const key = res.fieldErrors?.body;
          setError(key && te.has(key as never) ? te(key as never) : te(res.error));
          return;
        }
        setBody("");
        toast.success(t("replySent"));
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={send} className="flex flex-col gap-3">
        <Field label={closed ? t("reopenLabel") : t("replyLabel")} htmlFor="ticket-reply" error={error}>
          <Textarea
            id="ticket-reply"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            maxLength={8000}
            dir="auto"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "ticket-reply-desc" : undefined}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={pending} disabled={!body.trim()}>
            {t("send")}
          </Button>
          {!closed ? (
            <Button type="button" variant="outline" onClick={() => setConfirmClose(true)}>
              {t("close")}
            </Button>
          ) : null}
        </div>
      </form>
      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title={t("closeTitle")}
        description={t("closeBody")}
        confirmLabel={t("close")}
        cancelLabel={tc("cancel")}
        loading={closing}
        onConfirm={() =>
          startClose(async () => {
            try {
              const res = await closeTicketAction(ticketId);
              if (!res.ok) {
                toast.error(te(res.error));
                return;
              }
              setConfirmClose(false);
              toast.success(t("closed"));
              router.refresh();
            } catch {
              toast.error(te("network"));
            }
          })
        }
      />
    </div>
  );
}
