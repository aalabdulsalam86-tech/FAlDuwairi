"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markAllNotificationsReadAction, markNotificationReadAction } from "../actions";

export function MarkAllReadButton({ label, doneLabel }: { label: string; doneLabel: string }) {
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      loading={pending}
      onClick={() =>
        start(async () => {
          const res = await markAllNotificationsReadAction();
          if (!res.ok) {
            toast.error(te(res.error as never));
            return;
          }
          toast.success(doneLabel);
          router.refresh();
        })
      }
    >
      <CheckCheck aria-hidden />
      {label}
    </Button>
  );
}

export function MarkReadButton({ id, label, title }: { id: string; label: string; title: string }) {
  const te = useTranslations("errors");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      loading={pending}
      aria-label={`${label}: ${title}`}
      title={label}
      onClick={() =>
        start(async () => {
          const res = await markNotificationReadAction(id);
          if (!res.ok) {
            toast.error(te(res.error as never));
            return;
          }
          router.refresh();
        })
      }
    >
      <Check aria-hidden />
    </Button>
  );
}
