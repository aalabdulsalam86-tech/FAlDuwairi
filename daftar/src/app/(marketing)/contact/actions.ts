"use server";

import { after } from "next/server";
import { getLocale, getTranslations } from "next-intl/server";
import { runAction } from "@/server/actions";
import { AppError, type ActionResult } from "@/server/errors";
import { clientIp } from "@/server/rate-limit";
import { assertContactRateLimit, notifySupport, parseContactForm, saveContactMessage } from "@/server/services/contact";

export type ContactState = ActionResult<{ received: true }> | null;

/** Public contact form submission (no sign-in). Used with useActionState, so it also works before hydration. */
export async function submitContactAction(_prev: ContactState, formData: FormData): Promise<ContactState> {
  return runAction(async () => {
    const parsed = parseContactForm(Object.fromEntries(formData));
    if (parsed.kind === "invalid") throw new AppError("validation", undefined, { fieldErrors: parsed.fieldErrors });
    await assertContactRateLimit(await clientIp());
    // Bots get the same answer as people, so they don't learn to avoid the honeypot.
    if (parsed.kind === "spam") return { received: true as const };

    const locale = (await getLocale()) === "en" ? "en" : "ar";
    const saved = await saveContactMessage(parsed.data, locale);
    const t = await getTranslations("landing.contact.email");
    const labels = {
      subject: t("subject", { name: saved.name }),
      intro: t("intro"),
      name: t("name"),
      email: t("email"),
      phone: t("phone"),
      language: t("language"),
      message: t("message"),
      reference: t("reference"),
    };
    after(() => notifySupport(saved, labels));
    return { received: true as const };
  });
}
