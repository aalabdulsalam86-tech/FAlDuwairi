"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Body of the error.tsx boundaries: a plain message, "try again" and a way out. The error itself is only
 * logged to the console (production errors from the server carry a digest, never the message or stack).
 */
export function ErrorState({
  error,
  retry,
  homeHref,
  homeLabel,
  fullPage = false,
}: {
  error: unknown;
  retry: () => void;
  homeHref: string;
  homeLabel?: string;
  fullPage?: boolean;
}) {
  const t = useTranslations("common");
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div role="alert" className={cn("flex items-center justify-center px-4 py-16", fullPage && "min-h-dvh")}>
      <div className="w-full max-w-md text-center">
        <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-danger-soft text-danger-text">
          <AlertTriangle aria-hidden className="size-7" />
        </span>
        <h1 className="mt-5 text-2xl font-bold">{t("errorTitle")}</h1>
        <p className="mt-2 text-muted">{t("errorBody")}</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Button size="lg" onClick={() => retry()}>
            <RotateCcw aria-hidden />
            {t("retry")}
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href={homeHref}>{homeLabel ?? t("goHome")}</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
