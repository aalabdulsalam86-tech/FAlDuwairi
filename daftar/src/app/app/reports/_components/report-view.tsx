import { getTranslations } from "next-intl/server";
import { Info } from "lucide-react";
import { formatCell, type CellType, type ReportDocument } from "@/server/services/reports";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** Rows shown on screen per section; exports always carry every row. */
const SCREEN_ROWS = 300;

const numeric = (type: CellType) => type !== "text";

/** The report document as page content (also used by the print view). */
export async function ReportView({ doc, printable = false }: { doc: ReportDocument; printable?: boolean }) {
  const t = await getTranslations("reports");
  const cell = (value: ReportDocument["sections"][number]["rows"][number]["cells"][string], type: CellType) =>
    formatCell(value, type, doc.currency, doc.locale);

  return (
    <div className="space-y-4">
      {doc.estimated ? (
        <p className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-warning-text">
          <Info className="size-4 shrink-0" aria-hidden />
          {doc.estimatedLabel}
        </p>
      ) : null}

      {doc.summary.length > 0 ? (
        <section aria-labelledby={`${doc.key}-summary`}>
          <h2 id={`${doc.key}-summary`} className="sr-only">
            {t("summaryTitle")}
          </h2>
          <dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
            {doc.summary.map((s) => (
              <Card key={s.label} className="p-4">
                <dt className="flex items-center justify-between gap-2 text-sm text-muted">
                  {s.label}
                  {s.estimated ? <Badge tone="warning">{t("estimatedRow")}</Badge> : null}
                </dt>
                <dd className="num mt-1 text-xl font-bold">{cell(s.value, s.type)}</dd>
              </Card>
            ))}
          </dl>
        </section>
      ) : null}

      {doc.sections.map((section) => {
        const rows = printable ? section.rows : section.rows.slice(0, SCREEN_ROWS);
        const titleId = `${doc.key}-${section.key}`;
        return (
          <Card key={section.key} className={cn(printable && "break-inside-avoid-page shadow-none")}>
            <CardHeader>
              <CardTitle id={titleId}>{section.title}</CardTitle>
            </CardHeader>
            <CardContent>
              {section.rows.length === 0 && section.emptyText ? (
                <p className="py-6 text-center text-sm text-muted">{section.emptyText}</p>
              ) : (
                <div className={cn("overflow-x-auto rounded-md border border-border", !printable && "max-h-[70vh]")}>
                  <table className="w-full text-sm" aria-labelledby={titleId}>
                    <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
                      <tr>
                        {section.columns.map((c) => (
                          <th key={c.key} scope="col" className={cn("whitespace-nowrap px-3 py-2 font-medium", numeric(c.type) ? "text-end" : "text-start")}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {[...rows, ...(section.total ? [section.total] : [])].map((row, i) => (
                        <tr
                          key={i}
                          className={cn(
                            row.kind === "subtotal" && "bg-surface-2/50 font-semibold",
                            row.kind === "total" && "border-t-2 border-border-strong font-bold",
                          )}
                        >
                          {section.columns.map((c, j) => {
                            const content = (
                              <>
                                {cell(row.cells[c.key] ?? null, c.type)}
                                {j === 0 && row.estimated ? (
                                  <Badge tone="warning" className="ms-2 align-middle">
                                    {t("estimatedRow")}
                                  </Badge>
                                ) : null}
                              </>
                            );
                            return j === 0 ? (
                              <th key={c.key} scope="row" className={cn("px-3 py-2 font-[inherit]", numeric(c.type) ? "num text-end" : "text-start")}>
                                {content}
                              </th>
                            ) : (
                              <td key={c.key} className={cn("whitespace-nowrap px-3 py-2", numeric(c.type) ? "num text-end" : "text-start")}>
                                {content}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {!printable && section.rows.length > SCREEN_ROWS ? (
                <p className="mt-2 text-xs text-muted">{t("moreRows", { count: SCREEN_ROWS })}</p>
              ) : null}
            </CardContent>
          </Card>
        );
      })}

      {doc.notes.length > 0 ? (
        <section aria-labelledby={`${doc.key}-notes`} className="rounded-md border border-border bg-surface p-4">
          <h2 id={`${doc.key}-notes`} className="text-sm font-semibold">
            {t("notesTitle")}
          </h2>
          <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-muted">
            {doc.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
