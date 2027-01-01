import { GUEST_COOKIE } from "@/lib/config";
import { decodeGuestSession } from "@/lib/guest-session";
import { json, jsonError, parseBody } from "@/lib/http";
import { clientKey, LIMITS, rateLimit } from "@/lib/rate-limit";
import { route } from "@/lib/route";
import { flagSchema } from "@/lib/schemas";
import { submitFlag } from "@/lib/transcripts";

/** "That was wrong": needs the guest cookie of a participant in the line's meeting. */
export const POST = route(async (req, _ctx, b) => {
  const limit = rateLimit(`flags:${clientKey(req.headers)}`, LIMITS.flags);
  if (!limit.ok) {
    return jsonError(429, "rate_limited", "Too many reports; try again shortly", {
      retryAfterSeconds: limit.retryAfterSeconds,
    });
  }
  const body = await parseBody(req, flagSchema);
  if (!body.ok) return body.response;
  const guest = decodeGuestSession(req.cookies.get(GUEST_COOKIE)?.value, b.guestSecret);
  const result = await submitFlag(b, guest, body.data);
  if (!result.ok) return jsonError(result.status, result.code, result.message);
  return json({ ok: true }, { status: 201 });
});
