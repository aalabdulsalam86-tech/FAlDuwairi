"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { deleteExpenseAction } from "../actions";
import { ExpenseFormDialog, type CategoryOption, type ExpenseFormValues } from "./expense-form-dialog";

interface Shared {
  categories: CategoryOption[];
  currency: string;
  today: string;
  receiptsEnabled: boolean;
}

/** "Add expense"; also opened by the global quick action (/app/expenses?new=1). */
export function AddExpenseButton({ defaultOpen, ...shared }: Shared & { defaultOpen: boolean }) {
  const t = useTranslations("expenses");
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(defaultOpen);
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next && sp.get("new")) {
      const params = new URLSearchParams(sp.toString());
      params.delete("new");
      const qs = params.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    }
  };
  return (
    <>
      <Button onClick={() => onOpenChange(true)}>
        <Plus />
        {t("add")}
      </Button>
      <ExpenseFormDialog open={open} onOpenChange={onOpenChange} {...shared} />
    </>
  );
}

/** Edit / delete (soft delete, with confirmation) for one expense. */
export function ExpenseRowActions({ expense, ...shared }: Shared & { expense: ExpenseFormValues & { id: string } }) {
  const t = useTranslations("expenses");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [pending, start] = useTransition();

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("actions")}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil />
            {tc("edit")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDeleting(true)} className="text-danger-text">
            <Trash2 />
            {t("delete.action")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ExpenseFormDialog open={editing} onOpenChange={setEditing} initial={expense} {...shared} />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t("delete.title")}
        description={t("delete.description")}
        confirmLabel={t("delete.confirm")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={() =>
          start(async () => {
            try {
              const res = await deleteExpenseAction(expense.id);
              if (!res.ok) return void toast.error(te(res.error));
              toast.success(t("delete.done"));
              setDeleting(false);
              router.refresh();
            } catch {
              toast.error(te("network"));
            }
          })
        }
      />
    </>
  );
}
