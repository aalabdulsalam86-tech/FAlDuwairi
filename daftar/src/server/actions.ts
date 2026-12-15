import "server-only";
import { unstable_rethrow } from "next/navigation";
import { failure, toAppError, type ActionResult } from "./errors";

/** Wraps a service call for a server action: returns { ok, data } or a translated error code. */
export async function runAction<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    unstable_rethrow(error);
    const appError = toAppError(error);
    if (appError.code === "validation" && appError.details?.fieldErrors) {
      return { ok: false, error: "validation", fieldErrors: appError.details.fieldErrors as Record<string, string> };
    }
    return failure(error);
  }
}
