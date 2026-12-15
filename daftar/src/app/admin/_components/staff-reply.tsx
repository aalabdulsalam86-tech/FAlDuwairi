"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, NativeSelect, Textarea } from "@/components/ui/input";
import { staffReplyAction, ticketStatusAction } from "../actions";
import { useAdminErrors } from "./use-admin-errors";

export function StaffReply({ ticketId, status }: { ticketId: string; status: "open" | "pending" | "closed" }) {
  const t = useTranslations("admin.support");
  const errors = useAdminErrors();
  const router = useRouter();
  const [body, setBody] = useState("");
  const [after, setAfter] = useState<"pending" | "closed">("pending");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [changing, startChange] = useTransition();

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      try {
        const res = await staffReplyAction(ticketId, { body, status: after });
        if (!res.ok) {
          setError(errors.field(res.fieldErrors?.body) ?? errors.failure(res));
          return;
        }
        setBody("");
        toast.success(t("replySent"));
        router.refresh();
      } catch {
        toast.error(errors.network());
      }
    });
  };

  const setStatus = (next: "open" | "closed") =>
    startChange(async () => {
      try {
        const res = await ticketStatusAction(ticketId, next);
        if (!res.ok) {
          toast.error(errors.failure(res));
          return;
        }
        toast.success(t("statusChanged"));
        router.refresh();
      } catch {
        toast.error(errors.network());
      }
    });

  return (
    <form onSubmit={send} className="flex flex-col gap-3">
      <Field label={t("reply")} htmlFor="staff-reply" error={error} hint={t("replyHint")}>
        <Textarea
          id="staff-reply"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={5}
          maxLength={8000}
          dir="auto"
          aria-invalid={error ? true : undefined}
          aria-describedby="staff-reply-desc"
        />
      </Field>
      <Field label={t("afterReply")} htmlFor="staff-after">
        <NativeSelect id="staff-after" value={after} onChange={(e) => setAfter(e.target.value as "pending" | "closed")} className="sm:max-w-64">
          <option value="pending">{t("statusAfter.pending")}</option>
          <option value="closed">{t("statusAfter.closed")}</option>
        </NativeSelect>
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={pending} disabled={!body.trim()}>
          {t("send")}
        </Button>
        {status === "closed" ? (
          <Button type="button" variant="outline" loading={changing} onClick={() => setStatus("open")}>
            {t("reopen")}
          </Button>
        ) : (
          <Button type="button" variant="outline" loading={changing} onClick={() => setStatus("closed")}>
            {t("close")}
          </Button>
        )}
      </div>
    </form>
  );
}
