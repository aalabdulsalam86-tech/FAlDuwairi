"use server";

import { runAction } from "@/server/actions";
import { AppError } from "@/server/errors";
import { clientIp, hit } from "@/server/rate-limit";
import { decideQuotationPublic, isTokenShape } from "@/server/services/public-pages";
import { quotationDecisionSchema } from "@/lib/validation/quotation";

/** The customer's accept/decline from the public quotation link (no login; rate-limited per IP). */
export async function decideQuoteAction(token: string, decision: string) {
  return runAction(async () => {
    if (!isTokenShape(token)) throw new AppError("not_found");
    const parsed = quotationDecisionSchema.safeParse(decision);
    if (!parsed.success) throw new AppError("validation");
    if (!(await hit(`pub:quote-decide:${await clientIp()}`, 10, 60))) throw new AppError("rate_limited");
    return decideQuotationPublic(token, parsed.data);
  });
}
