"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Ban, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { reissueInvoiceAction, voidInvoiceAction } from "../actions";

/** Void / re-issue (with a reason) for issued invoices. */
export function InvoiceVoidActions({ invoiceId }: { invoiceId: string }) {
  const t = useTranslations("invoices.detail");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [mode, setMode] = useState<"void" | "reissue" | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const close = () => {
    setMode(null);
    setReason("");
    setError(null);
  };

  const submit = () =>
    start(async () => {
      try {
        if (mode === "void") {
          const res = await voidInvoiceAction(invoiceId, reason);
          if (!res.ok) {
            if (res.fieldErrors?.reason) return void setError(te(res.fieldErrors.reason as never));
            return void toast.error(te(res.error));
          }
          toast.success(t("voided"));
          close();
          router.refresh();
        } else if (mode === "reissue") {
          const res = await reissueInvoiceAction(invoiceId, reason);
          if (!res.ok) {
            if (res.fieldErrors?.reason) return void setError(te(res.fieldErrors.reason as never));
            return void toast.error(te(res.error));
          }
          toast.success(t("reissued", { number: res.data.invoiceNumber }));
          close();
          router.push(`/app/invoices/${res.data.id}`);
        }
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setMode("reissue")}>
        <RefreshCw />
        {t("reissue")}
      </Button>
      <Button type="button" variant="destructive-outline" onClick={() => setMode("void")}>
        <Ban />
        {t("void")}
      </Button>
      <ConfirmDialog
        open={mode !== null}
        onOpenChange={(o) => !o && close()}
        title={mode === "reissue" ? t("reissueTitle") : t("voidTitle")}
        description={mode === "reissue" ? t("reissueDescription") : t("voidDescription")}
        confirmLabel={mode === "reissue" ? t("reissue") : t("void")}
        cancelLabel={tc("cancel")}
        destructive={mode === "void"}
        loading={pending}
        onConfirm={submit}
      >
        <Field label={t("reason")} htmlFor="void-reason" error={error} className="mt-4">
          <Textarea
            id="void-reason"
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
            rows={3}
            maxLength={300}
            dir="auto"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "void-reason-desc" : undefined}
          />
        </Field>
      </ConfirmDialog>
    </>
  );
}
