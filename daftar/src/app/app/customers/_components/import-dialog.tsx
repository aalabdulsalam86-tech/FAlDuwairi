"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { FileUp } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { IMPORT_MAX_ROWS, type ImportField } from "@/lib/validation/customer";
import { formatPhone } from "@/lib/phone";
import type { ImportPreview, ImportPreviewRow } from "@/server/services/customers";
import { previewImportAction, runImportAction } from "../actions";

const MAX_FILE_BYTES = 5_000_000;
const PREVIEW_ROWS = 300;

/** Excel's "CSV UTF-8" carries a BOM (stripped here); plain "CSV" from Arabic Windows is windows-1256. */
async function readCsv(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder("utf-8").decode(buf);
  if (!utf8.includes("�")) return utf8;
  try {
    return new TextDecoder("windows-1256").decode(buf);
  } catch {
    return utf8;
  }
}

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("customers.import");
  const tc = useTranslations("common");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={t("title")} description={t("description", { max: IMPORT_MAX_ROWS })} closeLabel={tc("close")} className="sm:max-w-3xl">
        <ImportForm onDone={() => onOpenChange(false)} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ImportForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const t = useTranslations("customers.import");
  const tf = useTranslations("customers");
  const te = useTranslations("errors");
  const tfe = useTranslations("customers.fieldErrors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mode, setMode] = useState<"skip" | "update">("skip");
  const [reading, setReading] = useState(false);
  const [pending, start] = useTransition();

  const fieldLabel = (f: ImportField) =>
    f === "area" ? tf("address.area") : f === "notes" ? tf("form.notes") : tf(`form.${f}` as "form.name");
  const errorText = (key: string) => (te.has(key as never) ? te(key as never) : tfe.has(key as never) ? tfe(key as never) : te("validation"));

  const onFile = async (file: File | undefined) => {
    setPreview(null);
    setText(null);
    if (!file) return;
    setFileName(file.name);
    if (file.size > MAX_FILE_BYTES) {
      toast.error(t("headerErrors.tooManyRows", { max: IMPORT_MAX_ROWS }));
      return;
    }
    setReading(true);
    try {
      const content = await readCsv(file);
      const res = await previewImportAction(content);
      if (!res.ok) {
        toast.error(te(res.error));
        return;
      }
      setText(content);
      setPreview(res.data);
    } catch {
      toast.error(t("readFailed"));
    } finally {
      setReading(false);
    }
  };

  const importable = preview ? preview.counts.create + (mode === "update" ? preview.counts.existing : 0) : 0;

  const run = () =>
    start(async () => {
      if (!text) return;
      try {
        const res = await runImportAction(text, mode);
        if (!res.ok) {
          toast.error(te(res.error));
          return;
        }
        toast.success(t("done", res.data));
        onDone();
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const result = (r: ImportPreviewRow): { tone: BadgeProps["tone"]; text: string } => {
    switch (r.action) {
      case "create":
        return { tone: "success", text: t("result.create") };
      case "existing":
        return mode === "update"
          ? { tone: "info", text: t("result.update", { name: r.existingName ?? "" }) }
          : { tone: "neutral", text: t("result.skip", { name: r.existingName ?? "" }) };
      case "duplicate":
        return { tone: "neutral", text: t("result.duplicate", { line: r.duplicateOf ?? 0 }) };
      default:
        return { tone: "danger", text: t("result.error") };
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <label
          htmlFor="customers-csv"
          className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border-strong px-4 py-5 text-center text-sm hover:bg-surface-2 focus-within:outline-2 focus-within:outline-ring"
        >
          <FileUp className="size-6 text-muted" aria-hidden />
          <span className="font-medium">{fileName || t("choose")}</span>
          <span className="text-xs text-muted">{t("excelHint")}</span>
          <input
            id="customers-csv"
            type="file"
            accept=".csv,text/csv,text/plain"
            className="sr-only"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {reading ? (
          <p role="status" className="mt-2 text-sm text-muted">
            {t("reading")}
          </p>
        ) : null}
      </div>

      {preview?.headerError ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text">
          {t(`headerErrors.${preview.headerError}`, { max: IMPORT_MAX_ROWS })}
        </p>
      ) : null}

      {preview && !preview.headerError ? (
        <>
          <p className="text-xs text-muted">{t("columns", { columns: preview.columns.map(fieldLabel).join(locale === "ar" ? "، " : ", ") })}</p>
          <div className="flex flex-wrap gap-2" role="status">
            <Badge tone="success">{t("summary.create", { count: preview.counts.create })}</Badge>
            <Badge tone="info">{t("summary.existing", { count: preview.counts.existing })}</Badge>
            {preview.counts.duplicate ? <Badge tone="neutral">{t("summary.duplicate", { count: preview.counts.duplicate })}</Badge> : null}
            {preview.counts.error ? <Badge tone="danger">{t("summary.error", { count: preview.counts.error })}</Badge> : null}
          </div>
          {preview.counts.existing > 0 ? (
            <fieldset className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
              <legend className="mb-1 text-sm font-medium sm:mb-0 sm:me-2 sm:float-start">{t("existingMode")}</legend>
              {(["skip", "update"] as const).map((m) => (
                <label key={m} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                  <input type="radio" name="import-mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="size-5 accent-primary" />
                  {m === "skip" ? t("modeSkip") : t("modeUpdate")}
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="max-h-80 overflow-auto rounded-md border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-2 text-xs text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("colLine")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("colName")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("colPhone")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("colResult")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {preview.rows.slice(0, PREVIEW_ROWS).map((r) => {
                  const res = result(r);
                  const errs = Object.entries(r.errors) as [ImportField, string][];
                  return (
                    <tr key={r.line} className="align-top">
                      <td className="num px-3 py-2 text-muted">{r.line}</td>
                      <td className="max-w-40 truncate px-3 py-2">{r.name || "—"}</td>
                      <td className="num px-3 py-2 whitespace-nowrap" dir="ltr">
                        {r.phone ? formatPhone(r.phone) : "—"}
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={res.tone}>{res.text}</Badge>
                        {errs.length ? (
                          <ul className="mt-1 text-xs text-danger-text">
                            {errs.map(([f, key]) => (
                              <li key={f}>
                                {fieldLabel(f)}: {errorText(key)}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {preview.rows.length > PREVIEW_ROWS ? (
            <p className="text-xs text-muted">{t("previewLimited", { shown: PREVIEW_ROWS, total: preview.rows.length })}</p>
          ) : null}
          {importable === 0 ? <p className="text-sm text-muted">{t("nothingToImport")}</p> : null}
        </>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>
          {tc("cancel")}
        </Button>
        <Button type="button" onClick={run} loading={pending} disabled={!preview || Boolean(preview.headerError) || importable === 0 || reading}>
          {t("run")}
        </Button>
      </div>
    </div>
  );
}
