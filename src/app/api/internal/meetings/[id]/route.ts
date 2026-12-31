import { isMeetingOpen } from "@/lib/data/types";
import { json, jsonError } from "@/lib/http";
import { route, validId } from "@/lib/route";
import { bearerToken, safeEqual } from "@/lib/secrets";

type Ctx = { params: Promise<{ id: string }> };

/** For the translator worker only: mode, glossary and transcript setting. */
export const GET = route<Ctx>(async (req, { params }, b) => {
  const token = bearerToken(req.headers.get("authorization"));
  if (!token || !safeEqual(token, b.internalSecret)) {
    return jsonError(401, "unauthorized", "Invalid internal secret");
  }
  const { id } = await params;
  if (!validId(id)) return jsonError(404, "not_found", "Meeting not found");
  const m = await b.store.getMeetingById(id);
  if (!m) return jsonError(404, "not_found", "Meeting not found");
  return json({
    id: m.id,
    mode: m.mode,
    status: isMeetingOpen(m) ? "open" : "ended",
    saveTranscript: m.isTranscriptSaved,
    glossary: m.glossary,
  });
});
