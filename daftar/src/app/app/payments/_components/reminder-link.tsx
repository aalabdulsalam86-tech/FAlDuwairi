"use client";

import { MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { logMessageAction } from "../../orders/actions";

/**
 * Click-to-chat payment reminder (wa.me). The merchant reviews and sends it in WhatsApp;
 * we only log that the link was opened, never that it was delivered.
 */
export function ReminderLink({ href, orderId, label, ariaLabel }: { href: string; orderId: string | null; label: string; ariaLabel: string }) {
  return (
    <Button variant="outline" size="sm" asChild className="min-h-11 sm:min-h-9">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={ariaLabel}
        onClick={() => void logMessageAction(orderId, "payment_reminder", "link_opened").catch(() => undefined)}
      >
        <MessageCircle />
        {label}
      </a>
    </Button>
  );
}
