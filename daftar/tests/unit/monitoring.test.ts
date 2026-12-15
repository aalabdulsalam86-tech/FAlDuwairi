import { describe, expect, it } from "vitest";
import { buildEnvelope, parseDsn, scrub } from "@/lib/monitoring";

describe("error reporting", () => {
  it("parses Sentry DSNs and rejects anything else", () => {
    expect(parseDsn("https://abc123@o42.ingest.sentry.io/4507")).toEqual({
      envelopeUrl: "https://o42.ingest.sentry.io/api/4507/envelope/",
      publicKey: "abc123",
      dsn: "https://abc123@o42.ingest.sentry.io/4507",
    });
    expect(parseDsn("https://key@glitchtip.example.com/sub/7")?.envelopeUrl).toBe("https://glitchtip.example.com/sub/api/7/envelope/");
    expect(parseDsn(undefined)).toBeNull();
    expect(parseDsn("not a url")).toBeNull();
    expect(parseDsn("https://o42.ingest.sentry.io/4507")).toBeNull();
    expect(parseDsn("ftp://k@host/1")).toBeNull();
  });

  it("scrubs emails, phone numbers, ids and tokens", () => {
    const text = scrub(
      'duplicate key (phone)=(+965 3000 1234) for sara@example.com order 0b6f6a54-4d0a-4f6e-9a55-2f1f3b0e9b11 token AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-',
    );
    expect(text).not.toMatch(/3000|sara@|0b6f6a54|AbCdEf/);
    expect(text).toContain("[email]");
    expect(text).toContain("[number]");
    expect(text).toContain("[id]");
    expect(text).toContain("[token]");
  });

  it("builds a three-line envelope with no request details beyond method and route", () => {
    const body = buildEnvelope(new TypeError("boom for x@y.com"), { method: "POST", routePath: "/app/orders/[id]", routeType: "action", digest: "123" }, {
      dsn: "https://k@h/1",
      environment: "production",
      now: new Date("2026-12-16T00:00:00Z"),
      eventId: "a".repeat(32),
    });
    const [header, item, eventLine, rest] = body.split("\n");
    expect(JSON.parse(header!)).toEqual({ event_id: "a".repeat(32), sent_at: "2026-12-16T00:00:00.000Z", dsn: "https://k@h/1" });
    expect(JSON.parse(item!)).toEqual({ type: "event" });
    const event = JSON.parse(eventLine!);
    expect(event.exception.values[0]).toMatchObject({ type: "TypeError", value: "boom for [email]" });
    expect(event.transaction).toBe("/app/orders/[id]");
    expect(event.request).toEqual({ method: "POST" });
    expect(event.tags).toEqual({ route_type: "action", digest: "123" });
    expect(rest).toBe("");
  });
});
