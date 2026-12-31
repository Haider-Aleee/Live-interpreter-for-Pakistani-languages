import { describe, expect, it, beforeEach } from "vitest";
import { decodeGuestSession, encodeGuestSession } from "./guest-session";
import { generateJoinCode, JOIN_CODE_ALPHABET, JOIN_CODE_PATTERN, normaliseJoinCode } from "./join-code";
import { availableLanguages, containsGurmukhi, getLanguage } from "./languages";
import { rateLimit, resetRateLimits } from "./rate-limit";
import { createMeetingSchema, joinRequestSchema } from "./schemas";
import { bearerToken, safeEqual } from "./secrets";

describe("join codes", () => {
  it("are 10 characters with no look-alikes", () => {
    for (let i = 0; i < 200; i++) {
      const c = generateJoinCode();
      expect(c).toMatch(JOIN_CODE_PATTERN);
      expect(c).not.toMatch(/[01OIL]/);
    }
    expect(JOIN_CODE_ALPHABET).not.toMatch(/[01OIL]/);
  });
  it("are random", () => {
    const codes = new Set(Array.from({ length: 500 }, () => generateJoinCode()));
    expect(codes.size).toBe(500);
  });
  it("normalise what people type", () => {
    expect(normaliseJoinCode("abcd-efgh 23")).toBe("ABCDEFGH23");
  });
});

describe("guest session cookie", () => {
  const s = { participantId: "p1", meetingId: "m1" };
  it("round-trips", () => {
    const v = encodeGuestSession(s, "secret");
    expect(decodeGuestSession(v, "secret")).toMatchObject(s);
  });
  it("rejects a tampered payload or signature", () => {
    const v = encodeGuestSession(s, "secret");
    const [payload, mac] = v.split(".");
    const forged = Buffer.from(JSON.stringify({ p: "p2", m: "m1", e: 9e9 })).toString("base64url");
    expect(decodeGuestSession(`${forged}.${mac}`, "secret")).toBeNull();
    expect(decodeGuestSession(`${payload}.${mac}x`, "secret")).toBeNull();
    expect(decodeGuestSession(v, "other-secret")).toBeNull();
    expect(decodeGuestSession("garbage", "secret")).toBeNull();
  });
  it("expires after 24 hours", () => {
    const v = encodeGuestSession(s, "secret", 0);
    expect(decodeGuestSession(v, "secret", 24 * 3600 * 1000 + 1)).toBeNull();
  });
});

describe("secrets", () => {
  it("compares in constant time and exactly", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
  it("extracts bearer tokens", () => {
    expect(bearerToken("Bearer x.y")).toBe("x.y");
    expect(bearerToken("Basic x")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("rate limit", () => {
  beforeEach(() => resetRateLimits());
  it("allows `limit` requests per window", () => {
    const opts = { limit: 2, windowMs: 1000 };
    expect(rateLimit("k", opts, 0).ok).toBe(true);
    expect(rateLimit("k", opts, 10).ok).toBe(true);
    const third = rateLimit("k", opts, 20);
    expect(third.ok).toBe(false);
    expect(third.retryAfterSeconds).toBe(1);
    expect(rateLimit("k", opts, 1000).ok).toBe(true);
    expect(rateLimit("other", opts, 20).ok).toBe(true);
  });
});

describe("languages", () => {
  it("are Urdu, English and (when enabled) Punjabi, with direction", () => {
    expect(availableLanguages(false).map((l) => l.code)).toEqual(["ur", "en"]);
    expect(availableLanguages(true).map((l) => l.code)).toEqual(["ur", "en", "pa"]);
    expect(getLanguage("ur")?.dir).toBe("rtl");
    expect(getLanguage("pa")?.htmlLang).toBe("pa-Arab");
    expect(getLanguage("en")?.dir).toBe("ltr");
    expect(getLanguage("fr")).toBeUndefined();
  });
  it("detect Gurmukhi script", () => {
    expect(containsGurmukhi("ਸਤ ਸ੍ਰੀ ਅਕਾਲ")).toBe(true);
    expect(containsGurmukhi("اج دی meeting")).toBe(false);
  });
});

describe("schemas", () => {
  it("clean and bound meeting input", () => {
    const r = createMeetingSchema.parse({
      title: "  Budget\nreview ",
      mode: "room",
      glossary: [{ source: "BISP", target: "BISP" }],
    });
    expect(r.title).toBe("Budget review");
    expect(r.isTranscriptSaved).toBe(false);
    expect(createMeetingSchema.safeParse({ title: "", mode: "room" }).success).toBe(false);
    expect(createMeetingSchema.safeParse({ title: "x", mode: "party" }).success).toBe(false);
    const many = Array.from({ length: 51 }, () => ({ source: "a", target: "b" }));
    expect(createMeetingSchema.safeParse({ title: "x", mode: "online", glossary: many }).success).toBe(false);
    const long = [{ source: "a".repeat(81), target: "b" }];
    expect(createMeetingSchema.safeParse({ title: "x", mode: "online", glossary: long }).success).toBe(false);
  });
  it("require consent and a valid code to join", () => {
    const base = { code: "abcdefgh23", name: "Ali", lang: "ur" };
    expect(joinRequestSchema.safeParse({ ...base, consent: true }).success).toBe(true);
    expect(joinRequestSchema.safeParse({ ...base, consent: false }).success).toBe(false);
    expect(joinRequestSchema.safeParse({ ...base, consent: true, code: "0000000000" }).success).toBe(false);
    expect(joinRequestSchema.safeParse({ ...base, consent: true, lang: "hi" }).success).toBe(false);
  });
});
