import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

const TONES = { issued: "info", paid: "success", void: "danger" } as const;

export function InvoiceStatusBadge({ status }: { status: keyof typeof TONES }) {
  const t = useTranslations("invoices.status");
  return <Badge tone={TONES[status]}>{t(status)}</Badge>;
}
