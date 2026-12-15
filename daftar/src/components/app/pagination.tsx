import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/** Server-side pagination links that keep the other query parameters. */
export function Pagination({
  page,
  pages,
  basePath,
  params,
}: {
  page: number;
  pages: number;
  basePath: string;
  params: Record<string, string | string[] | undefined>;
}) {
  const t = useTranslations("common");
  if (pages <= 1) return null;
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (typeof v === "string" && v && k !== "page") sp.set(k, v);
    sp.set("page", String(p));
    return `${basePath}?${sp.toString()}`;
  };
  return (
    <nav className="mt-4 flex items-center justify-between gap-2" aria-label={t("page", { page, pages })}>
      <Button variant="outline" size="sm" asChild={page > 1} disabled={page <= 1}>
        {page > 1 ? (
          <Link href={href(page - 1)}>
            <ChevronRight className="ltr:rotate-180" />
            {t("previous")}
          </Link>
        ) : (
          <span>
            <ChevronRight className="ltr:rotate-180" />
            {t("previous")}
          </span>
        )}
      </Button>
      <span className="num text-sm text-muted">{t("page", { page, pages })}</span>
      <Button variant="outline" size="sm" asChild={page < pages} disabled={page >= pages}>
        {page < pages ? (
          <Link href={href(page + 1)}>
            {t("next")}
            <ChevronLeft className="ltr:rotate-180" />
          </Link>
        ) : (
          <span>
            {t("next")}
            <ChevronLeft className="ltr:rotate-180" />
          </span>
        )}
      </Button>
    </nav>
  );
}
