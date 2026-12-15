import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

/** Stock state for a tracked product or option. Renders nothing when stock is not tracked. */
export function StockBadge({
  tracked,
  stock,
  isLow,
  isOut,
  className,
}: {
  tracked: boolean;
  stock: number;
  isLow: boolean;
  isOut: boolean;
  className?: string;
}) {
  const t = useTranslations("products.stock");
  if (!tracked) return null;
  if (isOut)
    return (
      <Badge tone="danger" className={className}>
        {t("out")}
      </Badge>
    );
  return (
    <Badge tone={isLow ? "warning" : "success"} className={className}>
      <span className="num">{t(isLow ? "low" : "inStock", { count: stock })}</span>
    </Badge>
  );
}
