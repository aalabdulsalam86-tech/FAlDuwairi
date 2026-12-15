"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Plus, Tags } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import type { ExpenseKind } from "@/lib/validation/expense";
import { createCategoryAction, setCategoryArchivedAction } from "../actions";
import { categoryName } from "./expense-form-dialog";

export interface ManagedCategory {
  id: string;
  key: string | null;
  nameAr: string;
  nameEn: string;
  kind: ExpenseKind;
  isArchived: boolean;
}

/** Built-in categories (read only) and the business's own ones (add, archive, restore). */
export function CategoriesDialog({ categories }: { categories: ManagedCategory[] }) {
  const t = useTranslations("expenses");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ nameAr: string; nameEn: string; kind: ExpenseKind }>({ nameAr: "", nameEn: "", kind: "operating" });

  const builtIn = categories.filter((c) => c.key !== null);
  const custom = categories.filter((c) => c.key === null);

  const add = () =>
    start(async () => {
      try {
        const res = await createCategoryAction(draft);
        if (!res.ok) {
          toast.error(res.fieldErrors?.nameAr === "conflict" ? t("categories.nameTaken") : te(res.error));
          return;
        }
        toast.success(t("categories.created"));
        setDraft({ nameAr: "", nameEn: "", kind: "operating" });
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const toggle = (c: ManagedCategory) =>
    start(async () => {
      setBusyId(c.id);
      try {
        const res = await setCategoryArchivedAction(c.id, !c.isArchived);
        if (!res.ok) return void toast.error(te(res.error));
        toast.success(c.isArchived ? t("categories.restoredToast") : t("categories.archivedToast"));
        router.refresh();
      } catch {
        toast.error(te("network"));
      } finally {
        setBusyId(null);
      }
    });

  const kindBadge = (kind: ExpenseKind) =>
    kind === "stock" ? <Badge tone="gold">{t("stockBadge")}</Badge> : <Badge tone="neutral">{t("kind.operating")}</Badge>;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Tags />
        {t("manageCategories")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={t("categories.title")} description={t("categories.description")} closeLabel={tc("close")}>
          <section aria-labelledby="cat-custom" className="mb-5">
            <h3 id="cat-custom" className="mb-2 text-sm font-semibold">
              {t("categories.custom")}
            </h3>
            {custom.length === 0 ? <p className="text-sm text-muted">{t("categories.noCustom")}</p> : null}
            <ul className="flex flex-col divide-y divide-border">
              {custom.map((c) => (
                <li key={c.id} className="flex min-h-12 items-center justify-between gap-2 py-1.5">
                  <span className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                    <span className={c.isArchived ? "text-muted line-through" : "font-medium"}>{categoryName(c, locale)}</span>
                    {kindBadge(c.kind)}
                    {c.isArchived ? <Badge tone="neutral">{t("categories.archived")}</Badge> : null}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    loading={pending && busyId === c.id}
                    disabled={pending}
                    aria-label={c.isArchived ? t("categories.restoreLabel", { name: categoryName(c, locale) }) : t("categories.archiveLabel", { name: categoryName(c, locale) })}
                    onClick={() => toggle(c)}
                  >
                    {c.isArchived ? <ArchiveRestore /> : <Archive />}
                    {c.isArchived ? t("categories.restore") : t("categories.archive")}
                  </Button>
                </li>
              ))}
            </ul>
            <form
              className="mt-3 flex flex-col gap-3 rounded-md border border-border bg-surface-2/60 p-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.nameAr.trim()) add();
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t("categories.nameAr")} htmlFor="mc-name-ar">
                  <Input id="mc-name-ar" dir="rtl" value={draft.nameAr} maxLength={60} onChange={(e) => setDraft({ ...draft, nameAr: e.target.value })} />
                </Field>
                <Field label={t("categories.nameEn")} htmlFor="mc-name-en" optional={tc("optional")}>
                  <Input id="mc-name-en" dir="ltr" value={draft.nameEn} maxLength={60} onChange={(e) => setDraft({ ...draft, nameEn: e.target.value })} />
                </Field>
              </div>
              <Field label={t("categories.kind")} htmlFor="mc-kind">
                <NativeSelect id="mc-kind" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as ExpenseKind })}>
                  <option value="operating">{t("categories.kindOperating")}</option>
                  <option value="stock">{t("categories.kindStock")}</option>
                </NativeSelect>
              </Field>
              <Button type="submit" size="sm" className="self-start" loading={pending && busyId === null} disabled={!draft.nameAr.trim() || pending}>
                <Plus />
                {t("categories.add")}
              </Button>
            </form>
          </section>
          <section aria-labelledby="cat-builtin">
            <h3 id="cat-builtin" className="mb-2 text-sm font-semibold">
              {t("categories.builtIn")}
            </h3>
            <ul className="flex flex-col divide-y divide-border">
              {builtIn.map((c) => (
                <li key={c.id} className="flex min-h-11 items-center justify-between gap-2 py-1.5 text-sm">
                  <span>{categoryName(c, locale)}</span>
                  {kindBadge(c.kind)}
                </li>
              ))}
            </ul>
          </section>
        </DialogContent>
      </Dialog>
    </>
  );
}
