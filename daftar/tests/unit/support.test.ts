import { describe, expect, it } from "vitest";
import ar from "@messages/ar";
import en from "@messages/en";
import { ticketInputSchema, ticketReplySchema, TICKET_STATUSES } from "@/lib/validation/support";

describe("support tickets", () => {
  it("accepts a normal message and trims it", () => {
    const r = ticketInputSchema.parse({ subject: "  Invoice logo  ", body: "My logo doesn't show on the PDF invoice." });
    expect(r.subject).toBe("Invoice logo");
  });

  it("asks for a subject and enough detail", () => {
    // The form shows the first message for each field.
    const issues = (v: unknown) => {
      const first = new Map<string, string>();
      for (const i of ticketInputSchema.safeParse(v).error?.issues ?? []) if (!first.has(String(i.path[0]))) first.set(String(i.path[0]), i.message);
      return [...first].map(([k, m]) => `${k}:${m}`);
    };
    expect(issues({ subject: "", body: "" })).toEqual(["subject:requiredField", "body:requiredField"]);
    expect(issues({ subject: "Hi", body: "help" })).toEqual(["subject:contact.subjectShort", "body:contact.bodyShort"]);
    expect(issues({ subject: "x".repeat(201), body: "y".repeat(8001) })).toEqual(["subject:tooLong", "body:tooLong"]);
  });

  it("validates replies", () => {
    expect(ticketReplySchema.safeParse({ body: "Thanks!" }).success).toBe(true);
    expect(ticketReplySchema.safeParse({ body: "   " }).success).toBe(false);
  });

  it("has a label for every ticket status in both languages", () => {
    for (const s of TICKET_STATUSES) {
      expect(ar.help.tickets.status[s]).toBeTruthy();
      expect(en.help.tickets.status[s]).toBeTruthy();
      expect(ar.admin.support.status[s]).toBeTruthy();
      expect(en.admin.support.status[s]).toBeTruthy();
    }
    expect(ar.help.contact.subjectShort && en.help.contact.bodyShort).toBeTruthy();
  });
});
