"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { sandboxCompleteAction } from "../actions";

export function SandboxButtons({ reference }: { reference: string }) {
  const t = useTranslations("subscription.sandbox");
  const ts = useTranslations("subscription");
  const te = useTranslations("errors");
  const router = useRouter();
  const [paying, startPay] = useTransition();
  const [failing, startFail] = useTransition();
  const run = (outcome: "pay" | "fail") =>
    (outcome === "pay" ? startPay : startFail)(async () => {
      try {
        const res = await sandboxCompleteAction({ reference, outcome });
        if (!res.ok) {
          const reason = typeof res.details?.reason === "string" ? `errors.${res.details.reason}` : null;
          toast.error(reason && ts.has(reason as never) ? ts(reason as never) : te(res.error));
          router.refresh();
          return;
        }
        router.push(`/app/subscription/return?checkout=${res.data.checkoutId}`);
      } catch {
        toast.error(te("network"));
      }
    });
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Button size="lg" className="flex-1" loading={paying} disabled={failing} onClick={() => run("pay")}>
        {t("pay")}
      </Button>
      <Button size="lg" variant="destructive-outline" className="flex-1" loading={failing} disabled={paying} onClick={() => run("fail")}>
        {t("fail")}
      </Button>
    </div>
  );
}
