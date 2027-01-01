import { jsonError } from "@/lib/http";
import { requireHost, route, validId } from "@/lib/route";
import { transcriptCsv } from "@/lib/transcripts";

type Ctx = { params: Promise<{ id: string }> };

/** The host's transcript as CSV: source, translation, languages, time and flags. */
export const GET = route<Ctx>(async (req, { params }, b) => {
  const auth = await requireHost(req, b);
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!validId(id)) return jsonError(404, "not_found", "Meeting not found");
  const lines = await b.store.listTranscript(auth.host.id, id);
  if (!lines) return jsonError(404, "not_found", "Meeting not found");
  return new Response(transcriptCsv(lines), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="meeting-${id.slice(0, 8)}-transcript.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
