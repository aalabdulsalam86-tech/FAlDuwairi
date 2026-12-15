"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { createTicketAction } from "../actions";

export function ContactForm() {
  const t = useTranslations("help.contact");
  const th = useTranslations("help");
  const te = useTranslations("errors");
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const err = (k: string) => {
    const key = errors[k];
    if (!key) return null;
    if (te.has(key as never)) return te(key as never);
    return th.has(key as never) ? th(key as never) : te("validation");
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setErrors({});
      try {
        const res = await createTicketAction({ subject, body });
        if (!res.ok) {
          if (res.fieldErrors) setErrors(res.fieldErrors);
          toast.error(te(res.error));
          return;
        }
        toast.success(t("sent"));
        setSubject("");
        setBody("");
        router.push(`/app/help/tickets/${res.data.id}`);
      } catch {
        toast.error(te("network"));
      }
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <Field label={t("subject")} htmlFor="ticket-subject" error={err("subject")}>
        <Input
          id="ticket-subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={200}
          required
          dir="auto"
          aria-invalid={errors.subject ? true : undefined}
          aria-describedby={errors.subject ? "ticket-subject-desc" : undefined}
        />
      </Field>
      <Field label={t("message")} htmlFor="ticket-body" error={err("body")} hint={t("messageHint")}>
        <Textarea
          id="ticket-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={5}
          maxLength={8000}
          required
          dir="auto"
          aria-invalid={errors.body ? true : undefined}
          aria-describedby="ticket-body-desc"
        />
      </Field>
      <p className="text-xs text-muted">{t("privacyNote")}</p>
      <Button type="submit" loading={pending} className="self-start">
        <Send className="rtl:-scale-x-100" />
        {t("send")}
      </Button>
    </form>
  );
}
