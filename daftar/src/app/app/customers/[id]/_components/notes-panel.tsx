"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { formatDateTime } from "@/lib/format";
import { addNoteAction } from "../../actions";

interface Note {
  id: string;
  body: string;
  createdAt: Date;
  authorName: string | null;
}

/** Append-only, timestamped notes with their author. */
export function NotesPanel({ customerId, notes, canWrite, timeZone }: { customerId: string; notes: Note[]; canWrite: boolean; timeZone: string }) {
  const t = useTranslations("customers.detail");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    start(async () => {
      try {
        const res = await addNoteAction(customerId, body);
        if (!res.ok) return void toast.error(te(res.error));
        toast.success(t("noteAdded"));
        setBody("");
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });
  };

  return (
    <div className="flex flex-col gap-4">
      {canWrite ? (
        <form onSubmit={submit} className="flex flex-col gap-2">
          <Label htmlFor="customer-note" className="sr-only">
            {t("addNote")}
          </Label>
          <Textarea id="customer-note" rows={2} maxLength={4000} value={body} placeholder={t("notePlaceholder")} onChange={(e) => setBody(e.target.value)} />
          <Button type="submit" variant="outline" className="self-end" loading={pending} disabled={!body.trim()}>
            {t("addNote")}
          </Button>
        </form>
      ) : null}
      {notes.length === 0 ? (
        <p className="text-sm text-muted">{t("noNotes")}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-md bg-surface-2 px-3 py-2 text-sm">
              <p className="whitespace-pre-line">{n.body}</p>
              <p className="mt-1 text-xs text-muted">
                <span className="num">{formatDateTime(n.createdAt, locale, timeZone)}</span> · {n.authorName ?? t("unknownAuthor")}
              </p>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
