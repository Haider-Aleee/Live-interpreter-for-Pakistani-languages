import { createMeeting } from "@/lib/meetings";
import { json, jsonError, parseBody } from "@/lib/http";
import { clientKey, LIMITS, rateLimit } from "@/lib/rate-limit";
import { requireHost, route } from "@/lib/route";
import { createMeetingSchema } from "@/lib/schemas";

export const GET = route(async (req, _ctx, b) => {
  const auth = await requireHost(req, b);
  if ("response" in auth) return auth.response;
  return json({ meetings: await b.store.listMeetings(auth.host.id) });
});

export const POST = route(async (req, _ctx, b) => {
  const auth = await requireHost(req, b);
  if ("response" in auth) return auth.response;
  const limit = rateLimit(`create:${auth.host.id}:${clientKey(req.headers)}`, LIMITS.createMeeting);
  if (!limit.ok) {
    return jsonError(429, "rate_limited", "Too many meetings created; try again shortly", {
      retryAfterSeconds: limit.retryAfterSeconds,
    });
  }
  const body = await parseBody(req, createMeetingSchema);
  if (!body.ok) return body.response;
  const meeting = await createMeeting(b, auth.host, body.data);
  return json({ meeting }, { status: 201 });
});
