import { jsonError } from "@/lib/http";
import { route, validId } from "@/lib/route";

/**
 * LiveKit webhooks: verifies the signature and records activity. An empty room
 * never ends a meeting (people reconnect); only the host or expiry does.
 */
export const POST = route(async (req, _ctx, b) => {
  const body = await req.text();
  let event;
  try {
    event = await b.livekit.receiveWebhook(body, req.headers.get("authorization"));
  } catch {
    return jsonError(401, "unauthorized", "Invalid webhook signature");
  }
  const room = event.room?.name;
  if (room && validId(room)) {
    await b.store.touchMeeting(room, new Date());
  }
  return new Response(null, { status: 204 });
});
