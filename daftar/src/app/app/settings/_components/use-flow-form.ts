"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import type { FlowResult } from "@/lib/validation/auth";
import { focusFirstError, issuesToFieldErrors, useFlowText } from "@/app/(auth)/_components/flow-text";

/**
 * Field errors, pending state and result handling shared by the settings forms.
 * Ids follow `${prefix}-${field path with dots as dashes}` so errors can focus their input.
 */
export function useFlowForm(prefix: string) {
  const { error: errorText, field } = useFlowText();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const id = (key: string) => `${prefix}-${key.replace(/\./g, "-")}`;

  const fail = (fe: Record<string, string>) => {
    setErrors(fe);
    focusFirstError(fe, id);
  };

  /** Client-side check with the shared schema; returns the parsed value or null (errors shown). */
  const check = <S extends z.ZodType>(schema: S, values: unknown): z.output<S> | null => {
    const res = schema.safeParse(values);
    if (res.success) {
      setErrors({});
      return res.data;
    }
    fail(issuesToFieldErrors(res.error.issues));
    return null;
  };

  const run = <T,>(action: () => Promise<FlowResult<T>>, onOk: (data: T) => void) =>
    start(async () => {
      const res = await action();
      if (!res.ok) {
        const fe = res.fieldErrors ?? {};
        if (Object.keys(fe).length > 0) fail(fe);
        if (Object.keys(fe).length === 0 || res.error !== "validation") toast.error(errorText(res.error));
        return;
      }
      setErrors({});
      onOk(res.data);
    });

  const err = (key: string) => (errors[key] ? field(errors[key]) : null);
  const describedBy = (key: string, hasHint = false) => (errors[key] || hasHint ? `${id(key)}-desc` : undefined);
  const clear = (key: string) =>
    setErrors((e) => {
      if (!e[key]) return e;
      const { [key]: _removed, ...rest } = e;
      return rest;
    });

  return { errors, setErrors, pending, run, check, err, id, describedBy, clear, errorText };
}
