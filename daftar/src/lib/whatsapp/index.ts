import { isDemoPhone, waNumber } from "@/lib/phone";

export const TEMPLATE_KEYS = ["order_confirmation", "payment_reminder", "order_ready", "out_for_delivery", "invoice"] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const PLACEHOLDERS = [
  "customer_name",
  "order_number",
  "order_total",
  "paid_amount",
  "remaining_amount",
  "delivery_date",
  "delivery_time",
  "business_name",
  "payment_link",
  "invoice_link",
  "tracking_link",
] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

export const DEFAULT_TEMPLATES: Record<TemplateKey, { ar: string; en: string }> = {
  order_confirmation: {
    ar: "هلا {{customer_name}} 🌷\n\nتم تأكيد طلبك رقم {{order_number}}\n\nقيمة الطلب: {{order_total}} د.ك\nالمدفوع: {{paid_amount}} د.ك\nالمتبقي: {{remaining_amount}} د.ك\n\nموعد التوصيل: {{delivery_date}}\n\nشكراً لثقتك في {{business_name}} 🤍",
    en: "Hi {{customer_name}} 🌷\n\nYour order {{order_number}} is confirmed.\n\nOrder total: KD {{order_total}}\nPaid: KD {{paid_amount}}\nRemaining: KD {{remaining_amount}}\n\nDelivery date: {{delivery_date}}\n\nThank you for choosing {{business_name}} 🤍",
  },
  payment_reminder: {
    ar: "هلا {{customer_name}} 🌷\n\nحبيت أذكرك بالمبلغ المتبقي لطلبك\nرقم {{order_number}}\n\nالمبلغ المتبقي: {{remaining_amount}} د.ك\n\n{{payment_link}}\n\nيعطيك العافية 🤍",
    en: "Hi {{customer_name}} 🌷\n\nA friendly reminder about the remaining balance for order {{order_number}}.\n\nRemaining: KD {{remaining_amount}}\n\n{{payment_link}}\n\nThank you 🤍",
  },
  order_ready: {
    ar: "هلا {{customer_name}}\n\nطلبك رقم {{order_number}} جاهز 🎉\n\nشكراً لاختيارك {{business_name}}",
    en: "Hi {{customer_name}}\n\nYour order {{order_number}} is ready 🎉\n\nThank you for choosing {{business_name}}",
  },
  out_for_delivery: {
    ar: "هلا {{customer_name}}\n\nطلبك بالطريج لك 🚗\n\nموعد التوصيل المتوقع: {{delivery_time}}",
    en: "Hi {{customer_name}}\n\nYour order is on its way 🚗\n\nExpected delivery: {{delivery_time}}",
  },
  invoice: {
    ar: "هلا {{customer_name}} 🌷\n\nهذي فاتورة طلبك رقم {{order_number}}:\n{{invoice_link}}\n\nشكراً لثقتك في {{business_name}} 🤍",
    en: "Hi {{customer_name}} 🌷\n\nHere is the invoice for order {{order_number}}:\n{{invoice_link}}\n\nThank you for choosing {{business_name}} 🤍",
  },
};

export type TemplateValues = Partial<Record<Placeholder, string | null | undefined>>;

/**
 * Fills {{placeholders}}. Unknown placeholders are left as typed so the merchant notices them;
 * known ones without a value become empty, and lines left empty because of that are removed.
 */
export function renderTemplate(body: string, values: TemplateValues): string {
  const lines: string[] = [];
  for (const line of body.split("\n")) {
    let known = 0;
    let filled = 0;
    const out = line.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (match, key: string) => {
      if (!(PLACEHOLDERS as readonly string[]).includes(key)) return match;
      known++;
      const v = values[key as Placeholder];
      if (v) filled++;
      return v ?? "";
    });
    // "Delivery date: {{delivery_date}}" without a date is dropped rather than sent half-empty.
    if (known > 0 && filled === 0) continue;
    lines.push(out);
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Click-to-chat link. The merchant reviews and sends the message themselves; nothing is sent automatically. */
export function whatsappLink(phoneE164: string | null | undefined, message: string): string {
  const text = encodeURIComponent(message);
  // Demo numbers are fictional: let the merchant pick a contact instead of opening a chat with them.
  return phoneE164 && !isDemoPhone(phoneE164) ? `https://wa.me/${waNumber(phoneE164)}?text=${text}` : `https://wa.me/?text=${text}`;
}

export function unknownPlaceholders(body: string): string[] {
  const found = new Set<string>();
  for (const m of body.matchAll(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g)) {
    if (m[1] && !(PLACEHOLDERS as readonly string[]).includes(m[1])) found.add(m[1]);
  }
  return [...found];
}
