"use client";

import dynamic from "next/dynamic";

// Loaded after hydration: no page shows a toast before the user does something, and pages that never toast
// (the marketing site) no longer download the library up front.
const Sonner = dynamic(() => import("sonner").then((m) => m.Toaster), { ssr: false });

export function Toaster({ dir }: { dir: "rtl" | "ltr" }) {
  return (
    <Sonner
      dir={dir}
      position="top-center"
      richColors
      closeButton
      toastOptions={{ classNames: { toast: "font-sans text-[15px]" } }}
    />
  );
}
