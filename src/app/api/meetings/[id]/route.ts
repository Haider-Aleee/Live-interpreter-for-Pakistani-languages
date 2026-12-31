import { deleteMeeting, endMeeting } from "@/lib/meetings";
import { json, jsonError, parseBody } from "@/lib/http";
import { requireHost, route, validId } from "@/lib/route";
import { updateMeetingSchema } from "@/lib/schemas";

type Ctx = { params: Promise<{ id: string }> };

const notFound = () => jsonError(404, "not_found", "Meeting not found");

export const GET = route<Ctx>(async (req, { params }, b) => {
  const auth = await requireHost(req, b);
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!validId(id)) return notFound();
  const meeting = await b.store.getMeetingForHost(auth.host.id, id);
  return meeting ? json({ meeting }) : notFound();
});

export const PATCH = route<Ctx>(async (req, { params }, b) => {
  const auth = await requireHost(req, b);
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!validId(id)) return notFound();
  const body = await parseBody(req, updateMeetingSchema);
  if (!body.ok) return body.response;
  if (body.data.glossary !== undefined) {
    // Takes effect as each translation session is next replaced.
    if (!(await b.store.setGlossary(auth.host.id, id, body.data.glossary))) return notFound();
  }
  if (body.data.status === "ended") {
    if (!(await endMeeting(b, auth.host, id))) return notFound();
  }
  const meeting = await b.store.getMeetingForHost(auth.host.id, id);
  return meeting ? json({ meeting }) : notFound();
});

export const DELETE = route<Ctx>(async (req, { params }, b) => {
  const auth = await requireHost(req, b);
  if ("response" in auth) return auth.response;
  const { id } = await params;
  if (!validId(id)) return notFound();
  if (!(await deleteMeeting(b, auth.host, id))) return notFound();
  return new Response(null, { status: 204 });
});
