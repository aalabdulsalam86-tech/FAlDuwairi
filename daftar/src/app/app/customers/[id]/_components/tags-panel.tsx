"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { assignTagAction, removeTagAction } from "../../actions";

interface Tag {
  id: string;
  name: string;
}

export function TagsPanel({ customerId, tags, allTags, canWrite }: { customerId: string; tags: Tag[]; allTags: Tag[]; canWrite: boolean }) {
  const t = useTranslations("customers.detail");
  const te = useTranslations("errors");
  const router = useRouter();
  const uid = useId();
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const suggestions = allTags.filter((x) => !tags.some((y) => y.id === x.id));

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) =>
    start(async () => {
      try {
        const res = await fn();
        if (!res.ok) return void toast.error(te((res.error ?? "unknown") as "unknown"));
        after?.();
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const value = name.trim();
    if (!value) return;
    const existing = allTags.find((x) => x.name === value);
    run(() => assignTagAction(customerId, existing ? { id: existing.id } : { name: value }), () => setName(""));
  };

  return (
    <div className="flex flex-col gap-3">
      {tags.length === 0 ? <p className="text-sm text-muted">{t("noTags")}</p> : null}
      {tags.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li key={tag.id} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border bg-surface-2 ps-3 text-sm">
              {tag.name}
              {canWrite ? (
                <button
                  type="button"
                  onClick={() => run(() => removeTagAction(customerId, tag.id))}
                  disabled={pending}
                  aria-label={t("removeTag", { name: tag.name })}
                  className="-my-1.5 flex size-11 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              ) : (
                <span className="pe-3" />
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {canWrite ? (
        <form onSubmit={add} className="flex items-end gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Label htmlFor={`tag-${uid}`} className="sr-only">
              {t("addTag")}
            </Label>
            <Input
              id={`tag-${uid}`}
              list={`tags-${uid}`}
              value={name}
              maxLength={40}
              autoComplete="off"
              placeholder={t("tagPlaceholder")}
              onChange={(e) => setName(e.target.value)}
            />
            <datalist id={`tags-${uid}`}>
              {suggestions.map((s) => (
                <option key={s.id} value={s.name} />
              ))}
            </datalist>
          </div>
          <Button type="submit" variant="outline" size="icon" aria-label={t("addTag")} loading={pending} disabled={!name.trim()}>
            {pending ? null : <Plus />}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
