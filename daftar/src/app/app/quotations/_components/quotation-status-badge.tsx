import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { QuotationStatusValue } from "@/lib/validation/quotation";

const TONES = { draft: "neutral", sent: "info", accepted: "success", declined: "danger", expired: "warning", converted: "primary" } as const;

export function QuotationStatusBadge({ status }: { status: QuotationStatusValue }) {
  const t = useTranslations("quotations.status");
  return <Badge tone={TONES[status]}>{t(status)}</Badge>;
}
