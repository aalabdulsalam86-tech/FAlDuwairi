"use client";

import { useTranslations } from "next-intl";

/** Turns server field-error keys into text: errors.json first, then this module's own field messages. */
export function useFieldError(errors: Record<string, string>) {
  const te = useTranslations("errors");
  const tf = useTranslations("customers.fieldErrors");
  return (path: string): string | null => {
    const key = errors[path];
    if (!key) return null;
    if (te.has(key as never)) return te(key as never);
    if (tf.has(key as never)) return tf(key as never);
    const field = path.split(".").pop() ?? "";
    if (tf.has(field as never)) return tf(field as never);
    return te("validation");
  };
}
