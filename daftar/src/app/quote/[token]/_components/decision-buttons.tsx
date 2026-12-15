"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { decideQuoteAction } from "../actions";

export function DecisionButtons({ token, businessName }: { token: string; businessName: string }) {
  const t = useTranslations("publicPages.quote");
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [choice, setChoice] = useState<"accepted" | "declined" | null>(null);

  const confirm = () =>
    start(async () => {
      if (!choice) return;
      try {
        const res = await decideQuoteAction(token, choice);
        if (!res.ok) return void toast.error(te(res.error));
        toast.success(choice === "accepted" ? t("thanksAccepted") : t("thanksDeclined"));
        setChoice(null);
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" size="lg" className="flex-1" onClick={() => setChoice("accepted")}>
          <Check />
          {t("accept")}
        </Button>
        <Button type="button" size="lg" variant="outline" className="flex-1" onClick={() => setChoice("declined")}>
          <X />
          {t("decline")}
        </Button>
      </div>
      <ConfirmDialog
        open={choice !== null}
        onOpenChange={(o) => !o && setChoice(null)}
        title={choice === "declined" ? t("declineTitle") : t("acceptTitle")}
        description={
          choice === "declined" ? t("declineDescription", { business: businessName }) : t("acceptDescription", { business: businessName })
        }
        confirmLabel={choice === "declined" ? t("decline") : t("accept")}
        cancelLabel={t("back")}
        destructive={choice === "declined"}
        loading={pending}
        onConfirm={confirm}
      />
    </>
  );
}
