"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { acceptInvitationAction, switchAccountAction } from "./actions";

export function AcceptButton({ token }: { token: string }) {
  const t = useTranslations("team");
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="lg"
      className="w-full"
      loading={pending}
      onClick={() =>
        start(async () => {
          try {
            const res = await acceptInvitationAction(token);
            // On success the action redirects; a returned value is always a failure.
            if (res && !res.ok) {
              const reason = typeof res.details?.reason === "string" ? res.details.reason : null;
              toast.error(reason === "email_mismatch" ? t("accept.emailMismatch") : te(res.error));
              // The invitation may have changed meanwhile (accepted, revoked, expired): show its current state.
              router.refresh();
            }
          } catch {
            toast.error(te("network"));
          }
        })
      }
    >
      {t("accept.button")}
    </Button>
  );
}

export function SwitchAccountButton({ token, variant = "outline" }: { token: string; variant?: "outline" | "primary" }) {
  const t = useTranslations("team.accept");
  const [pending, start] = useTransition();
  return (
    <Button variant={variant} className="w-full" loading={pending} onClick={() => start(() => switchAccountAction(token))}>
      {t("switchAccount")}
    </Button>
  );
}
