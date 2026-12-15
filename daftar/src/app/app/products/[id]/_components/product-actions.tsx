"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Copy, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteProductAction, duplicateProductAction, setProductActiveAction } from "../../actions";

export function ProductActions({ productId, isActive }: { productId: string; isActive: boolean }) {
  const t = useTranslations("products.detail");
  const tp = useTranslations("products");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<null | "delete" | "archive">(null);

  const fail = (error: string): void => {
    toast.error(error === "plan_limit" ? tp("errors.limitReached") : te(error as never));
  };

  const setActive = (active: boolean) =>
    start(async () => {
      try {
        const res = await setProductActiveAction(productId, active);
        if (!res.ok) return fail(res.error);
        toast.success(active ? t("restored") : t("archived"));
        setConfirm(null);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const duplicate = () =>
    start(async () => {
      try {
        const res = await duplicateProductAction(productId);
        if (!res.ok) return fail(res.error);
        toast.success(t("duplicated"));
        router.push(`/app/products/${res.data.id}`);
      } catch {
        toast.error(te("network"));
      }
    });

  const remove = () =>
    start(async () => {
      try {
        const res = await deleteProductAction(productId);
        if (!res.ok) return fail(res.error);
        toast.success(t("deleted"));
        router.push("/app/products");
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <>
      <Button variant="outline" asChild>
        <Link href={`/app/products/${productId}/edit`}>
          <Pencil />
          {tc("edit")}
        </Link>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label={tc("more")} disabled={pending}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={duplicate}>
            <Copy />
            {t("duplicate")}
          </DropdownMenuItem>
          {isActive ? (
            <DropdownMenuItem onSelect={() => setConfirm("archive")}>
              <Archive />
              {t("archive")}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => setActive(true)}>
              <ArchiveRestore />
              {t("restore")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setConfirm("delete")} className="text-danger-text">
            <Trash2 />
            {tc("delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={confirm === "archive"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("archiveTitle")}
        description={t("archiveDescription")}
        confirmLabel={t("archive")}
        cancelLabel={tc("cancel")}
        loading={pending}
        onConfirm={() => setActive(false)}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={t("deleteTitle")}
        description={t("deleteDescription")}
        confirmLabel={tc("delete")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={remove}
      />
    </>
  );
}
