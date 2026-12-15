"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { submitContactAction, type ContactState } from "../actions";

export interface ContactFormStrings {
  name: string;
  contact: string;
  contactHint: string;
  message: string;
  messageHint: string;
  honeypot: string;
  submit: string;
  sending: string;
  successTitle: string;
  successBody: string;
  sendAnother: string;
  privacyNote: string;
  privacyLink: string;
  /** Field error keys (requiredField, tooLong, invalidContact, messageTooShort) and action error codes. */
  errors: Record<string, string>;
}

type FieldName = "name" | "contact" | "message";
const FIELDS: readonly FieldName[] = ["name", "contact", "message"];

export function ContactForm({ strings, startedAt, limits }: { strings: ContactFormStrings; startedAt: number; limits: { name: number; contact: number; message: number; messageMin: number } }) {
  // Remounting with a new key gives a fresh form (and a fresh action state) after a successful send.
  const [round, setRound] = useState(0);
  return <ContactFormInner key={round} strings={strings} startedAt={startedAt} limits={limits} onReset={() => setRound((r) => r + 1)} />;
}

function ContactFormInner({
  strings: s,
  startedAt,
  limits,
  onReset,
}: {
  strings: ContactFormStrings;
  startedAt: number;
  limits: { name: number; contact: number; message: number; messageMin: number };
  onReset: () => void;
}) {
  const [state, formAction, pending] = useActionState<ContactState, FormData>(submitContactAction, null);
  const [values, setValues] = useState<Record<FieldName, string>>({ name: "", contact: "", message: "" });
  const successRef = useRef<HTMLDivElement>(null);

  const fieldErrors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const formError = state && !state.ok && !state.fieldErrors ? (s.errors[state.error] ?? s.errors.unknown) : null;
  const errorFor = (f: FieldName) => {
    const key = fieldErrors[f];
    return key ? (s.errors[key] ?? s.errors.validation ?? key) : null;
  };

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      successRef.current?.focus();
      return;
    }
    const first = FIELDS.find((f) => state.fieldErrors?.[f]);
    if (first) document.getElementById(`contact-${first}`)?.focus();
  }, [state]);

  if (state?.ok) {
    return (
      <div ref={successRef} tabIndex={-1} role="status" className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface p-8 text-center outline-none">
        <CheckCircle2 aria-hidden className="size-10 text-success" />
        <h3 className="text-lg font-bold">{s.successTitle}</h3>
        <p className="text-muted">{s.successBody}</p>
        <Button variant="outline" onClick={onReset}>
          {s.sendAnother}
        </Button>
      </div>
    );
  }

  const bind = (f: FieldName, hasHint = false) => ({
    id: `contact-${f}`,
    name: f,
    value: values[f],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [f]: e.target.value })),
    "aria-invalid": errorFor(f) ? true : undefined,
    "aria-describedby": errorFor(f) || hasHint ? `contact-${f}-desc` : undefined,
  });

  return (
    <form action={formAction} className="relative space-y-5" noValidate>
      <input type="hidden" name="startedAt" value={startedAt} />
      {/* Honeypot: hidden from people and assistive tech, filled in by naive bots. */}
      <div aria-hidden="true" className="absolute -start-[9999px] top-0 h-px w-px overflow-hidden">
        <label htmlFor="contact-website">{s.honeypot}</label>
        <input id="contact-website" type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      <Field label={s.name} htmlFor="contact-name" error={errorFor("name")}>
        <Input {...bind("name")} autoComplete="name" required maxLength={limits.name} />
      </Field>
      <Field label={s.contact} htmlFor="contact-contact" error={errorFor("contact")} hint={s.contactHint}>
        <Input {...bind("contact", true)} type="text" inputMode="email" autoComplete="email" dir="ltr" required maxLength={limits.contact} />
      </Field>
      <Field label={s.message} htmlFor="contact-message" error={errorFor("message")} hint={s.messageHint}>
        <Textarea {...bind("message", true)} rows={6} required minLength={limits.messageMin} maxLength={limits.message} />
      </Field>

      {formError ? (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-text">
          {formError}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted">
          {s.privacyNote}{" "}
          <Link href="/privacy" className="font-medium text-primary underline-offset-4 hover:underline">
            {s.privacyLink}
          </Link>
        </p>
        <Button type="submit" size="lg" loading={pending} className="sm:min-w-40">
          {pending ? s.sending : s.submit}
        </Button>
      </div>
    </form>
  );
}
