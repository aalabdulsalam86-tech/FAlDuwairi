"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Ban, Check, ChefHat, Copy, MoreHorizontal, PackageCheck, Pencil, Printer, RotateCcw, Trash2, Truck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, Textarea } from "@/components/ui/input";
import { STATUS_TRANSITIONS } from "@/lib/validation/order";
import type { OrderStatus } from "@/lib/finance";
import { changeStatusAction, deleteDraftAction, deliveryFailedAction } from "../../actions";

const ICONS: Partial<Record<OrderStatus, React.ReactNode>> = {
  pending: <RotateCcw />,
  confirmed: <Check />,
  preparing: <ChefHat />,
  ready: <PackageCheck />,
  out_for_delivery: <Truck />,
  completed: <Check />,
  returned: <RotateCcw />,
};

/** The single most useful next step for each status, shown as the primary button. */
const PRIMARY_NEXT: Partial<Record<OrderStatus, OrderStatus>> = {
  draft: "confirmed",
  pending: "confirmed",
  confirmed: "preparing",
  preparing: "ready",
  ready: "out_for_delivery",
  out_for_delivery: "completed",
};

export function OrderActions({
  orderId,
  status,
  fulfillment,
  editable,
  targets,
  canWriteOrders,
  canReportFailure,
  canManageBilling = false,
}: {
  orderId: string;
  status: OrderStatus;
  fulfillment: string;
  editable: boolean;
  /** Statuses this user may move the order to (computed on the server with the same rules it enforces). */
  targets: OrderStatus[];
  canWriteOrders: boolean;
  canReportFailure: boolean;
  /** Adds an upgrade button to the message when confirming would pass the plan's monthly order limit. */
  canManageBilling?: boolean;
}) {
  const t = useTranslations("orders.detail");
  const ts = useTranslations("statuses.order");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<null | "cancel" | "return" | "delete" | "failed">(null);
  const [reason, setReason] = useState("");

  const allowed = targets.filter((s) => (STATUS_TRANSITIONS[status] ?? []).includes(s) && !(s === "out_for_delivery" && fulfillment !== "delivery"));
  let primary = PRIMARY_NEXT[status];
  if (primary === "out_for_delivery" && fulfillment !== "delivery") primary = "completed";
  if (primary && !allowed.includes(primary)) primary = undefined;
  const secondary = allowed.filter((s) => s !== primary && s !== "cancelled" && s !== "returned");

  const run = (to: OrderStatus, why?: string) =>
    start(async () => {
      try {
        const res = await changeStatusAction(orderId, to, why ?? null);
        if (!res.ok) {
          if (res.error === "plan_limit" && canManageBilling) {
            toast.error(te(res.error), {
              action: { label: tc("upgrade"), onClick: () => router.push("/app/subscription?limit=orders") },
            });
          } else {
            toast.error(te(res.error));
          }
          return;
        }
        const warnings = (res.data as { warnings?: string[] } | null)?.warnings ?? [];
        for (const w of warnings) toast.warning(t(`warnings.${w}` as never));
        toast.success(t("statusChanged", { status: ts(to) }));
        setDialog(null);
        setReason("");
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {primary ? (
        <Button onClick={() => run(primary)} loading={pending} className="flex-1 sm:flex-none">
          {ICONS[primary]}
          {t(`next.${primary}` as never)}
        </Button>
      ) : null}
      {secondary.map((s) => (
        <Button key={s} variant="outline" onClick={() => run(s)} disabled={pending}>
          {ICONS[s]}
          {t(`next.${s}` as never)}
        </Button>
      ))}
      {editable && canWriteOrders ? (
        <Button variant="outline" asChild>
          <Link href={`/app/orders/${orderId}/edit`}>
            <Pencil />
            {tc("edit")}
          </Link>
        </Button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label={tc("more")}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canWriteOrders ? (
            <DropdownMenuItem asChild>
              <Link href={`/app/orders/new?from=${orderId}`}>
                <Copy />
                {t("duplicate")}
              </Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={() => window.print()}>
            <Printer />
            {t("printSlip")}
          </DropdownMenuItem>
          {fulfillment === "delivery" && (status === "out_for_delivery" || status === "ready") && canReportFailure ? (
            <DropdownMenuItem onSelect={() => setDialog("failed")}>
              <TriangleAlert />
              {t("deliveryFailed")}
            </DropdownMenuItem>
          ) : null}
          {allowed.includes("returned") ? (
            <DropdownMenuItem onSelect={() => setDialog("return")}>
              <RotateCcw />
              {t("markReturned")}
            </DropdownMenuItem>
          ) : null}
          {allowed.includes("cancelled") || (status === "draft" && canWriteOrders) ? <DropdownMenuSeparator /> : null}
          {allowed.includes("cancelled") ? (
            <DropdownMenuItem onSelect={() => setDialog("cancel")} className="text-danger-text">
              <Ban />
              {t("cancelOrder")}
            </DropdownMenuItem>
          ) : null}
          {status === "draft" && canWriteOrders ? (
            <DropdownMenuItem onSelect={() => setDialog("delete")} className="text-danger-text">
              <Trash2 />
              {t("deleteDraft")}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <ConfirmDialog
        open={dialog === "cancel" || dialog === "return" || dialog === "failed"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={dialog === "cancel" ? t("cancelTitle") : dialog === "return" ? t("returnTitle") : t("failedTitle")}
        description={dialog === "cancel" ? t("cancelDescription") : dialog === "return" ? t("returnDescription") : t("failedDescription")}
        confirmLabel={dialog === "cancel" ? t("cancelOrder") : dialog === "return" ? t("markReturned") : t("deliveryFailed")}
        cancelLabel={tc("back")}
        destructive={dialog !== "failed"}
        loading={pending}
        onConfirm={() => {
          if (dialog === "failed") {
            if (reason.trim().length < 2) {
              toast.error(te("requiredField"));
              return;
            }
            start(async () => {
              try {
                const res = await deliveryFailedAction(orderId, reason);
                if (!res.ok) return void toast.error(te(res.error));
                toast.success(tc("saved"));
                setDialog(null);
                setReason("");
                router.refresh();
              } catch {
                toast.error(te("network"));
              }
            });
            return;
          }
          run(dialog === "cancel" ? "cancelled" : "returned", reason);
        }}
      >
        <Field label={t("reason")} htmlFor="status-reason" optional={dialog === "failed" ? undefined : tc("optional")} className="mt-4">
          <Textarea id="status-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
        </Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("deleteDraftTitle")}
        description={t("deleteDraftDescription")}
        confirmLabel={tc("delete")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={() =>
          start(async () => {
            try {
              const res = await deleteDraftAction(orderId);
              if (!res.ok) return void toast.error(te(res.error));
              toast.success(t("draftDeleted"));
              router.push("/app/orders");
            } catch {
              toast.error(te("network"));
            }
          })
        }
      />
    </div>
  );
}
