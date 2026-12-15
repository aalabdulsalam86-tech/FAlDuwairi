import type { BadgeProps } from "@/components/ui/badge";

export const TICKET_TONE: Record<string, BadgeProps["tone"]> = { open: "info", pending: "warning", closed: "neutral" };
