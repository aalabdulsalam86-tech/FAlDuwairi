"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@/components/marketing/error-state";

/** Error boundary inside the app shell: the navigation stays usable, the page offers "try again". */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("nav");
  return <ErrorState error={error} retry={retry} homeHref="/app/dashboard" homeLabel={t("dashboard")} />;
}
