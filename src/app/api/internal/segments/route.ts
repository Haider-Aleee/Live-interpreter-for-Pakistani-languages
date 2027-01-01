import { json, jsonError, parseBody } from "@/lib/http";
import { route } from "@/lib/route";
import { segmentBatchSchema } from "@/lib/schemas";
import { bearerToken, safeEqual } from "@/lib/secrets";
import { saveSegmentBatch } from "@/lib/transcripts";

/** For the translator worker only: saves a batch of finished lines. Idempotent by id. */
export const POST = route(async (req, _ctx, b) => {
  const token = bearerToken(req.headers.get("authorization"));
  if (!token || !safeEqual(token, b.internalSecret)) {
    return jsonError(401, "unauthorized", "Invalid internal secret");
  }
  const body = await parseBody(req, segmentBatchSchema);
  if (!body.ok) return body.response;
  const result = await saveSegmentBatch(b, body.data);
  if (!result.ok) return jsonError(result.status, result.code, result.message);
  return json({ saved: result.saved });
});
