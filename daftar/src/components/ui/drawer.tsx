"use client";

import * as React from "react";
import { Drawer as V } from "vaul";
import { cn } from "@/lib/utils";

export const Drawer = V.Root;
export const DrawerTrigger = V.Trigger;
export const DrawerClose = V.Close;

/** Mobile bottom sheet. */
export function DrawerContent({
  className,
  children,
  title,
  description,
  ...props
}: React.ComponentProps<typeof V.Content> & { title: React.ReactNode; description?: React.ReactNode }) {
  return (
    <V.Portal>
      <V.Overlay className="fixed inset-0 z-50 bg-black/40" />
      <V.Content
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 mt-24 flex max-h-[90dvh] flex-col rounded-t-xl border border-border bg-surface safe-bottom",
          className,
        )}
        {...props}
      >
        <div className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-border-strong" aria-hidden />
        <div className="px-5 pb-2 pt-3">
          <V.Title className="text-lg font-semibold">{title}</V.Title>
          {description ? <V.Description className="text-sm text-muted">{description}</V.Description> : null}
        </div>
        <div className="overflow-y-auto px-5 pb-6">{children}</div>
      </V.Content>
    </V.Portal>
  );
}
