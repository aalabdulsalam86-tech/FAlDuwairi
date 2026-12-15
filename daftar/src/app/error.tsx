"use client";

import { ErrorState } from "@/components/marketing/error-state";

/** Error boundary for every page under the root layout (marketing pages, auth pages, public links). */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <main id="main">
      <ErrorState error={error} retry={retry} homeHref="/" fullPage />
    </main>
  );
}
