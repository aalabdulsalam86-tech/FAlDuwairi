import "server-only";
import { pgCode, pgConstraint, pgMessage } from "./db";
import { FinanceError } from "@/lib/finance";

/** Error codes are translated on the client (messages/{ar,en}/errors.json). Never send raw DB errors to users. */
export type AppErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "validation"
  | "plan_limit"
  | "plan_feature"
  | "conflict"
  | "duplicate_phone"
  | "rate_limited"
  | "read_only"
  | "invalid_state"
  | "discount_exceeds_subtotal"
  | "unknown";

export class AppError extends Error {
  constructor(
    public readonly code: AppErrorCode,
    message?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
    this.name = "AppError";
  }
}

export type ActionResult<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: AppErrorCode; details?: Record<string, unknown>; fieldErrors?: Record<string, string> };

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof FinanceError) {
    return new AppError(error.code === "DISCOUNT_EXCEEDS_SUBTOTAL" ? "discount_exceeds_subtotal" : "validation", error.message);
  }
  const code = pgCode(error);
  const message = pgMessage(error);
  if (message.startsWith("PLAN_LIMIT:")) {
    return new AppError("plan_limit", message, { metric: message.slice("PLAN_LIMIT:".length) });
  }
  if (code === "42501") return new AppError("forbidden", message);
  if (code === "23505") {
    const constraint = pgConstraint(error);
    if (constraint === "customers_phone_key") return new AppError("duplicate_phone", message);
    return new AppError("conflict", message, { constraint });
  }
  if (code === "23514" || code === "23502" || code === "22P02" || code === "23503") return new AppError("validation", message);
  return new AppError("unknown", message);
}

export function failure(error: unknown): { ok: false; error: AppErrorCode; details?: Record<string, unknown> } {
  const appError = toAppError(error);
  if (appError.code === "unknown") {
    console.error("[daftar] unexpected error", error);
  }
  return { ok: false, error: appError.code, details: appError.details };
}
