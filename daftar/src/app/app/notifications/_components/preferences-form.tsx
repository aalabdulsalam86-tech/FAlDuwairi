"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { NotificationPreference } from "@/server/services/notifications";
import { saveNotificationPreferencesAction } from "../actions";

/** Per-type switches for in-app notifications and email copies (email needs in-app). */
export function PreferencesForm({ initial }: { initial: NotificationPreference[] }) {
  const t = useTranslations("notifications");
  const te = useTranslations("errors");
  const [prefs, setPrefs] = useState(initial);
  const [pending, start] = useTransition();
  const [dirty, setDirty] = useState(false);

  const update = (type: NotificationPreference["type"], patch: Partial<NotificationPreference>) => {
    setDirty(true);
    setPrefs((list) =>
      list.map((p) => {
        if (p.type !== type) return p;
        const next = { ...p, ...patch };
        return next.inApp ? next : { ...next, email: false };
      }),
    );
  };

  if (prefs.length === 0) return <p className="text-sm text-muted">{t("preferences.none")}</p>;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await saveNotificationPreferencesAction(prefs);
          if (!res.ok) {
            toast.error(te(res.error as never));
            return;
          }
          setPrefs(res.data);
          setDirty(false);
          toast.success(t("preferences.saved"));
        });
      }}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">{t("preferences.title")}</caption>
          <thead className="text-xs text-muted">
            <tr className="border-b border-border">
              <th scope="col" className="py-2 text-start font-medium">
                <span className="sr-only">{t("filterLabel")}</span>
              </th>
              <th scope="col" className="w-24 py-2 text-center font-medium">
                {t("preferences.inApp")}
              </th>
              <th scope="col" className="w-24 py-2 text-center font-medium">
                {t("preferences.email")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {prefs.map((p) => {
              const typeLabel = t(`types.${p.type}`);
              return (
                <tr key={p.type}>
                  <th scope="row" className="py-3 pe-3 text-start font-normal">
                    <span className="block font-medium">{typeLabel}</span>
                    <span className="block text-xs text-muted">{t(`typeHints.${p.type}`)}</span>
                  </th>
                  <td className="text-center">
                    <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
                      <Switch
                        checked={p.inApp}
                        onCheckedChange={(v) => update(p.type, { inApp: v })}
                        aria-label={t("preferences.toggleLabel", { channel: t("preferences.inApp"), type: typeLabel })}
                      />
                    </label>
                  </td>
                  <td className="text-center">
                    <label className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center" title={p.inApp ? undefined : t("preferences.emailNeedsInApp")}>
                      <Switch
                        checked={p.email}
                        disabled={!p.inApp}
                        onCheckedChange={(v) => update(p.type, { email: v })}
                        aria-label={t("preferences.toggleLabel", { channel: t("preferences.email"), type: typeLabel })}
                        aria-describedby={p.inApp ? undefined : "email-needs-in-app"}
                      />
                    </label>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p id="email-needs-in-app" className="mt-2 text-xs text-muted">
        {t("preferences.emailNeedsInApp")}
      </p>
      <div className="mt-4 flex justify-end">
        <Button type="submit" loading={pending} disabled={!dirty}>
          {t("preferences.save")}
        </Button>
      </div>
    </form>
  );
}
