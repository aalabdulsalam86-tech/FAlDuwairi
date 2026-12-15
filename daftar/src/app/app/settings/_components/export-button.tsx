"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFlowText } from "@/app/(auth)/_components/flow-text";

/** Downloads the ZIP from the export route (which re-checks the session and permission). */
export function ExportButton() {
  const t = useTranslations("settings.data");
  const { error: errorText } = useFlowText();
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      const res = await fetch("/app/settings/export", { cache: "no-store", credentials: "same-origin" });
      if (!res.ok) {
        const code = res.status === 401 ? "unauthenticated" : (await res.text()).trim();
        toast.error(errorText(/^[a-z_]+$/.test(code) ? code : "unknown"));
        return;
      }
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "daftar-export.zip";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success(t("done"));
    } catch {
      toast.error(errorText("network"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button type="button" onClick={download} loading={busy}>
      <Download aria-hidden />
      {t("download")}
    </Button>
  );
}
