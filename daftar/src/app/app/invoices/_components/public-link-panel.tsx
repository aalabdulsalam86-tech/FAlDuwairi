"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Copy, ExternalLink, Link2, Plus, Share2, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { formatDateTime } from "@/lib/format";
import { LINK_EXPIRY_OPTIONS } from "@/lib/validation/invoice";
import { createPublicLinkAction, revokePublicLinkAction } from "../actions";

export interface LinkRowView {
  id: string;
  createdAt: string;
  expiresAt: string | null;
  lastAccessedAt: string | null;
  url: string | null;
}

const EXPIRY_LABEL = { never: "expiryNever", "7": "expiry7", "30": "expiry30", "90": "expiry90" } as const;

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Customer link for an invoice, quotation or order: create (with optional expiry), copy, share, turn off. */
export function PublicLinkPanel({
  type,
  resourceId,
  links,
  canManage,
  timezone,
  idPrefix = "link",
  onChange,
}: {
  type: "invoice" | "order" | "quotation";
  resourceId: string;
  links: LinkRowView[];
  canManage: boolean;
  timezone: string;
  idPrefix?: string;
  /** Called after a link is created or turned off (the page is refreshed as well). */
  onChange?: () => void;
}) {
  const t = useTranslations("invoices.links");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [expiry, setExpiry] = useState<(typeof LINK_EXPIRY_OPTIONS)[number]>("never");
  const [revoking, setRevoking] = useState<string | null>(null);
  const current = links.find((l) => l.url)?.url ?? null;

  const create = () =>
    start(async () => {
      try {
        const res = await createPublicLinkAction(type, resourceId, expiry);
        if (!res.ok) return void toast.error(te(res.error));
        toast.success(t("created"));
        if (await copyText(res.data.url)) toast.success(tc("copied"));
        onChange?.();
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const revoke = (linkId: string) =>
    start(async () => {
      try {
        const res = await revokePublicLinkAction(type, linkId);
        if (!res.ok) return void toast.error(te(res.error));
        toast.success(t("revoked"));
        setRevoking(null);
        onChange?.();
        router.refresh();
      } catch {
        toast.error(te("network"));
      }
    });

  const share = async (url: string) => {
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({ url });
        return;
      } catch {
        // Cancelled by the user or not allowed: fall back to copying.
      }
    }
    await copyWithToast(url);
  };

  const copyWithToast = async (text: string) => {
    if (await copyText(text)) toast.success(tc("copied"));
    else toast.error(t("copyFailed"));
  };

  return (
    <div className="flex flex-col gap-3">
      {current ? (
        <div className="flex flex-col gap-2">
          <Field label={t("linkLabel")} htmlFor={`${idPrefix}-url`}>
            <Input id={`${idPrefix}-url`} readOnly value={current} dir="ltr" className="num text-sm" onFocus={(e) => e.currentTarget.select()} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => void copyWithToast(current)}
            >
              <Copy />
              {t("copy")}
            </Button>
            <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => void share(current)}>
              <Share2 />
              {t("share")}
            </Button>
            <Button variant="ghost" size="sm" className="min-h-11" asChild>
              <a href={current} target="_blank" rel="noopener noreferrer">
                <ExternalLink />
                {t("open")}
              </a>
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">{t("none")}</p>
      )}

      {links.length > 0 ? (
        <div>
          <p className="mb-1 text-xs font-medium text-muted">{t("active")}</p>
          <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
            {links.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <div className="min-w-0 text-muted">
                  <p>{t("createdAt", { date: formatDateTime(l.createdAt, locale, timezone) })}</p>
                  <p>{l.lastAccessedAt ? t("lastOpened", { date: formatDateTime(l.lastAccessedAt, locale, timezone) }) : t("neverOpened")}</p>
                  {l.expiresAt ? <p>{t("expiresAt", { date: formatDateTime(l.expiresAt, locale, timezone) })}</p> : null}
                  {!l.url ? <p className="text-warning-text">{t("hidden")}</p> : null}
                </div>
                {canManage ? (
                  <Button type="button" variant="ghost" size="icon" aria-label={t("revoke")} onClick={() => setRevoking(l.id)} disabled={pending}>
                    <Unlink />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {canManage ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field label={t("expiry")} htmlFor={`${idPrefix}-expiry`} className="min-w-36 flex-1">
            <NativeSelect id={`${idPrefix}-expiry`} value={expiry} onChange={(e) => setExpiry(e.target.value as typeof expiry)}>
              {LINK_EXPIRY_OPTIONS.map((o) => (
                <option key={o} value={o}>
                  {t(EXPIRY_LABEL[o])}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Button type="button" variant={current ? "outline" : "primary"} onClick={create} loading={pending}>
            {current ? <Plus /> : <Link2 />}
            {current ? t("createNew") : t("create")}
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={t("revokeTitle")}
        description={t("revokeDescription")}
        confirmLabel={t("revoke")}
        cancelLabel={tc("cancel")}
        destructive
        loading={pending}
        onConfirm={() => revoking && revoke(revoking)}
      />
    </div>
  );
}
