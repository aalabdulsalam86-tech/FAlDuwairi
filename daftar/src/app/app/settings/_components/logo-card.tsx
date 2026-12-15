"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/dialog";
import { LOGO_MAX_BYTES, LOGO_TYPES } from "@/lib/validation/settings";
import { removeLogoAction, uploadLogoAction } from "../actions";
import { useFlowForm } from "./use-flow-form";

export function LogoCard({ logoUrl, businessName }: { logoUrl: string | null; businessName: string }) {
  const t = useTranslations("settings.business.logo");
  const tcommon = useTranslations("common");
  const router = useRouter();
  const f = useFlowForm("logo");
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(logoUrl);
  const [confirm, setConfirm] = useState(false);

  const onFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > LOGO_MAX_BYTES) return f.setErrors({ logo: "logoTooLarge" });
    if (!(LOGO_TYPES as readonly string[]).includes(file.type)) return f.setErrors({ logo: "logoType" });
    const fd = new FormData();
    fd.set("logo", file);
    f.run(
      () => uploadLogoAction(fd),
      (data) => {
        setUrl(data.logoUrl);
        toast.success(t("uploaded"));
        router.refresh();
      },
    );
  };

  const onRemove = () =>
    f.run(
      () => removeLogoAction(),
      () => {
        setConfirm(false);
        setUrl(null);
        toast.success(t("removed"));
        router.refresh();
      },
    );

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription className="mt-1">{t("description")}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface-2">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage
            <img src={url} alt={t("alt", { name: businessName })} className="size-full object-contain" />
          ) : (
            <ImagePlus className="size-7 text-muted" aria-label={t("none")} />
          )}
        </span>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              id={f.id("logo")}
              type="file"
              accept={LOGO_TYPES.join(",")}
              className="sr-only"
              tabIndex={-1}
              aria-describedby={f.describedBy("logo")}
              onChange={(e) => {
                onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button type="button" variant="outline" loading={f.pending && !confirm} onClick={() => input.current?.click()}>
              {url ? t("change") : t("upload")}
            </Button>
            {url ? (
              <Button type="button" variant="ghost" onClick={() => setConfirm(true)} disabled={f.pending}>
                {t("remove")}
              </Button>
            ) : null}
          </div>
          {f.errors.logo ? (
            <p id={`${f.id("logo")}-desc`} role="alert" className="text-sm text-danger-text">
              {f.err("logo")}
            </p>
          ) : null}
        </div>
      </CardContent>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("removeTitle")}
        description={t("removeBody")}
        confirmLabel={t("remove")}
        cancelLabel={tcommon("cancel")}
        destructive
        loading={f.pending}
        onConfirm={onRemove}
      />
    </Card>
  );
}
