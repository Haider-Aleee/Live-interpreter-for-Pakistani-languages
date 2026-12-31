/**
 * Signed guest cookie: HMAC-SHA256 over {participant, meeting, expiry}.
 * HttpOnly, Secure, SameSite=Lax; tied to one participant and one meeting.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { GUEST_COOKIE, GUEST_COOKIE_MAX_AGE_SECONDS } from "./config";

export interface GuestSession {
  participantId: string;
  meetingId: string;
  expiresAt: number; // unix seconds
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString("base64url");
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function encodeGuestSession(
  session: Omit<GuestSession, "expiresAt">,
  secret: string,
  now = Date.now(),
): string {
  if (!secret) throw new Error("GUEST_SESSION_SECRET is not set");
  const body: GuestSession = {
    ...session,
    expiresAt: Math.floor(now / 1000) + GUEST_COOKIE_MAX_AGE_SECONDS,
  };
  const payload = b64url(
    JSON.stringify({ p: body.participantId, m: body.meetingId, e: body.expiresAt }),
  );
  return `${payload}.${sign(payload, secret)}`;
}

export function decodeGuestSession(
  value: string | undefined | null,
  secret: string,
  now = Date.now(),
): GuestSession | null {
  if (!value || !secret) return null;
  const [payload, mac, extra] = value.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof data.p !== "string" || typeof data.m !== "string" || typeof data.e !== "number") {
      return null;
    }
    if (data.e * 1000 <= now) return null;
    return { participantId: data.p, meetingId: data.m, expiresAt: data.e };
  } catch {
    return null;
  }
}

export const guestCookieOptions = {
  name: GUEST_COOKIE,
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: GUEST_COOKIE_MAX_AGE_SECONDS,
};
