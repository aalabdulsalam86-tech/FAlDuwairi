"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowLeftRight, Check, Pencil, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { convertQuotationAction, markQuotationSentAction, recordQuotationDecisionAction } from "../actions";

type Confirm = "accepted" | "declined" | "convert" | null;

/** Merchant actions on a quotation; each shows only when the current status allows it. */
export function QuotationActions({
  quotationId,
  canEdit,
  canMarkSent,
  canDecide,
  canConvert,
}: {
  quotationId: string;
  canEdit: boolean;
  canMarkSent: boolean;
  canDecide: boolean;
  canConvert: boolean;
}) {
  const t = useTranslations("quotations.detail");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState<Confirm>(null);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    start(async () => {
      try {
        const res = await fn();
        if (!res.ok) return void toast.error(te((res.error ?? "unknown") as never));
        toast.success(success);
        setConfirm(null);
        if (after) after();
        else router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const onConfirm = () => {
    if (confirm === "accepted" || confirm === "declined") {
      const decision = confirm;
      run(() => recordQuotationDecisionAction(quotationId, decision), t("decisionSaved"));
    } else if (confirm === "convert") {
      start(async () => {
        try {
          const res = await convertQuotationAction(quotationId);
          if (!res.ok) return void toast.error(te(res.error));
          toast.success(t("converted", { number: res.data.orderNumber }));
          setConfirm(null);
          router.push(`/app/orders/${res.data.orderId}`);
        } catch {
          toast.error(te("network"));
        }
      });
    }
  };

  const dialog =
    confirm === "accepted"
      ? { title: t("acceptTitle"), description: t("acceptDescription"), label: t("accept") }
      : confirm === "declined"
        ? { title: t("declineTitle"), description: t("declineDescription"), label: t("decline") }
        : { title: t("convertTitle"), description: t("convertDescription"), label: t("convert") };

  return (
    <>
      {canConvert ? (
        <Button type="button" onClick={() => setConfirm("convert")}>
          <ArrowLeftRight />
          {t("convert")}
        </Button>
      ) : null}
      {canEdit ? (
        <Button variant="outline" asChild>
          <Link href={`/app/quotations/${quotationId}/edit`}>
            <Pencil />
            {t("edit")}
          </Link>
        </Button>
      ) : null}
      {canMarkSent ? (
        <Button type="button" variant="outline" loading={pending && confirm === null} onClick={() => run(() => markQuotationSentAction(quotationId), t("markedSent"))}>
          <Send />
          {t("markSent")}
        </Button>
      ) : null}
      {canDecide ? (
        <>
          <Button type="button" variant="outline" onClick={() => setConfirm("accepted")}>
            <Check />
            {t("accept")}
          </Button>
          <Button type="button" variant="destructive-outline" onClick={() => setConfirm("declined")}>
            <X />
            {t("decline")}
          </Button>
        </>
      ) : null}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={dialog.title}
        description={dialog.description}
        confirmLabel={dialog.label}
        cancelLabel={tc("cancel")}
        destructive={confirm === "declined"}
        loading={pending}
        onConfirm={onConfirm}
      />
    </>
  );
}
