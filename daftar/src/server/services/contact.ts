import "server-only";
import { z } from "zod";
import { normalizePhone } from "@/lib/phone";
import { withSystem } from "@/server/db";
import { escapeHtml, sendEmail } from "@/server/email";
import { AppError } from "@/server/errors";
import { hit } from "@/server/rate-limit";

/**
 * Public contact form (/contact). Anyone can write, so:
 * - a hidden honeypot field and a minimum fill time drop most bots silently (they still see "sent");
 * - submissions are rate limited per IP and globally;
 * - messages are stored in app.contact_messages through the system connection (no app_user access);
 * - support is notified by email when SUPPORT_EMAIL is set.
 */

export const CONTACT_LIMITS = { name: 120, contact: 254, messageMin: 10, message: 4000 } as const;
/** Submissions faster than this after the page was rendered are treated as bots. */
export const MIN_FILL_MS = 2_500;
const PER_IP = { max: 5, windowSeconds: 15 * 60 };
const GLOBAL = { max: 200, windowSeconds: 60 * 60 };

export type ContactFieldError = "requiredField" | "tooLong" | "invalidContact" | "messageTooShort";

export interface ContactSubmission {
  name: string;
  email: string | null;
  phone: string | null;
  message: string;
}

export type ParsedContact =
  | { kind: "valid"; data: ContactSubmission }
  | { kind: "invalid"; fieldErrors: Partial<Record<"name" | "contact" | "message", ContactFieldError>> }
  | { kind: "spam" };

const emailSchema = z.email();

function text(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\r\n?/g, "\n").trim() : "";
}

/** Validates the raw form fields. Pure: no I/O, so it is unit tested directly. */
export function parseContactForm(raw: Record<string, unknown>, now: number = Date.now()): ParsedContact {
  if (text(raw.website) !== "") return { kind: "spam" };
  const startedAt = Number(text(raw.startedAt));
  if (Number.isFinite(startedAt) && startedAt > 0 && now - startedAt < MIN_FILL_MS) return { kind: "spam" };

  const name = text(raw.name).replace(/\s+/g, " ");
  const contact = text(raw.contact);
  const message = text(raw.message);
  const fieldErrors: Extract<ParsedContact, { kind: "invalid" }>["fieldErrors"] = {};

  if (!name) fieldErrors.name = "requiredField";
  else if (name.length > CONTACT_LIMITS.name) fieldErrors.name = "tooLong";

  let email: string | null = null;
  let phone: string | null = null;
  if (!contact) fieldErrors.contact = "requiredField";
  else if (contact.length > CONTACT_LIMITS.contact) fieldErrors.contact = "tooLong";
  else if (contact.includes("@")) {
    if (emailSchema.safeParse(contact).success) email = contact;
    else fieldErrors.contact = "invalidContact";
  } else {
    phone = normalizePhone(contact);
    if (!phone) fieldErrors.contact = "invalidContact";
  }

  if (!message) fieldErrors.message = "requiredField";
  else if (message.length < CONTACT_LIMITS.messageMin) fieldErrors.message = "messageTooShort";
  else if (message.length > CONTACT_LIMITS.message) fieldErrors.message = "tooLong";

  if (Object.keys(fieldErrors).length > 0) return { kind: "invalid", fieldErrors };
  return { kind: "valid", data: { name, email, phone, message } };
}

/** Throws rate_limited when this IP (or everyone together) has sent too many messages recently. */
export async function assertContactRateLimit(ip: string): Promise<void> {
  const [perIp, global] = await Promise.all([
    hit(`contact:ip:${ip}`, PER_IP.max, PER_IP.windowSeconds),
    hit("contact:all", GLOBAL.max, GLOBAL.windowSeconds),
  ]);
  if (!perIp || !global) throw new AppError("rate_limited");
}

export interface StoredContactMessage extends ContactSubmission {
  id: string;
  locale: "ar" | "en";
}

export async function saveContactMessage(data: ContactSubmission, locale: "ar" | "en"): Promise<StoredContactMessage> {
  const [row] = await withSystem(
    (tx) => tx<{ id: string }[]>`
      insert into app.contact_messages (name, email, phone, message, locale)
      values (${data.name}, ${data.email}, ${data.phone}, ${data.message}, ${locale})
      returning id`,
  );
  if (!row) throw new AppError("unknown", "contact message was not stored");
  return { ...data, id: row.id, locale };
}

export interface ContactEmailLabels {
  subject: string;
  intro: string;
  name: string;
  email: string;
  phone: string;
  language: string;
  message: string;
  reference: string;
}

/** SUPPORT_EMAIL, when set to a valid address. */
export function supportEmail(): string | null {
  const value = process.env.SUPPORT_EMAIL?.trim();
  return value && emailSchema.safeParse(value).success ? value : null;
}

/** Emails the support inbox about a new message. Never throws: the message is already stored. */
export async function notifySupport(message: StoredContactMessage, labels: ContactEmailLabels): Promise<void> {
  const to = supportEmail();
  if (!to) return;
  const rows: [string, string][] = [
    [labels.name, message.name],
    ...(message.email ? [[labels.email, message.email] as [string, string]] : []),
    ...(message.phone ? [[labels.phone, message.phone] as [string, string]] : []),
    [labels.language, message.locale],
    [labels.reference, message.id],
  ];
  const text = [labels.intro, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", `${labels.message}:`, message.message].join("\n");
  const html = `<p>${escapeHtml(labels.intro)}</p><table cellpadding="4">${rows
    .map(([k, v]) => `<tr><th style="text-align:start">${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`)
    .join("")}</table><p><strong>${escapeHtml(labels.message)}:</strong></p><p style="white-space:pre-wrap">${escapeHtml(message.message)}</p>`;
  try {
    await sendEmail({
      to,
      subject: labels.subject.replace(/[\r\n]+/g, " ").slice(0, 150),
      text,
      html,
      idempotencyKey: `contact-${message.id}`,
    });
  } catch (error) {
    console.error("[daftar] contact notification failed", error instanceof Error ? error.message : error);
  }
}
