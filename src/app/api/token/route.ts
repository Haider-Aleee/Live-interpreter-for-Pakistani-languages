import { NextResponse } from "next/server";
import { GUEST_COOKIE } from "@/lib/config";
import { decodeGuestSession, encodeGuestSession, guestCookieOptions } from "@/lib/guest-session";
import { jsonError, parseBody } from "@/lib/http";
import { joinMeeting } from "@/lib/meetings";
import { clientKey, LIMITS, rateLimit } from "@/lib/rate-limit";
import { route } from "@/lib/route";
import { joinRequestSchema } from "@/lib/schemas";

/**
 * Join a meeting: takes join code, name, language and consent. Records the
 * participant, sets the guest cookie and returns a LiveKit token. The token's
 * room configuration dispatches the translator when the room is created.
 */
export const POST = route(async (req, _ctx, b) => {
  const limit = rateLimit(`token:${clientKey(req.headers)}`, LIMITS.token);
  if (!limit.ok) {
    return jsonError(429, "rate_limited", "Too many attempts; try again shortly", {
      retryAfterSeconds: limit.retryAfterSeconds,
    });
  }
  const body = await parseBody(req, joinRequestSchema);
  if (!body.ok) return body.response;

  const host = await b.auth.getHost(req.cookies);
  const guest = decodeGuestSession(req.cookies.get(GUEST_COOKIE)?.value, b.guestSecret);
  const result = await joinMeeting(b, body.data, { host, guest });
  if (!result.ok) return jsonError(result.status, result.code, result.message);

  const res = NextResponse.json(
    {
      token: result.token,
      serverUrl: result.serverUrl,
      participantId: result.participant.id,
      isHost: result.isHost,
      meeting: result.meeting,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
  res.cookies.set({
    ...guestCookieOptions,
    value: encodeGuestSession(
      { participantId: result.participant.id, meetingId: result.meeting.id },
      b.guestSecret,
    ),
  });
  return res;
});
