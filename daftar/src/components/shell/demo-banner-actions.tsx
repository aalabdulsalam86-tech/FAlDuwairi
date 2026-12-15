"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { switchBusinessAction } from "@/app/actions/session";
import { resetDemoAction } from "@/app/actions/demo";

export function DemoBannerActions({ realBusinessId }: { realBusinessId: string | null }) {
  const t = useTranslations("common");
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-2">
      <Button size="sm" variant="outline" loading={pending} onClick={() => start(() => resetDemoAction())}>
        {t("demoReset")}
      </Button>
      {realBusinessId ? (
        <Button size="sm" variant="gold" disabled={pending} onClick={() => start(() => switchBusinessAction(realBusinessId))}>
          {t("demoExit")}
        </Button>
      ) : null}
    </div>
  );
}
