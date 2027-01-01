/**
 * Phase 5: saved segments, flags, export, delete.
 * BUILD_PROMPT: no text is stored when transcripts are off; deleting a meeting
 * removes everything attached to it; sending the same segment twice is safe.
 */
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeHostAuth } from "@/lib/auth";
import { setBackendForTests } from "@/lib/backend";
import { MemoryStore } from "@/lib/data/memory-store";
import { FakeLiveKitGateway } from "@/lib/livekit";
import { resetRateLimits } from "@/lib/rate-limit";
import { csvCell } from "@/lib/transcripts";
import * as meetings from "./meetings/route";
import * as meeting from "./meetings/[id]/route";
import * as exportRoute from "./meetings/[id]/export/route";
import * as token from "./token/route";
import * as segmentsRoute from "./internal/segments/route";
import * as flags from "./flags/route";

const HOST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const HOST_B = "bbbbbbbb-0000-4000-8000-000000000002";
const INTERNAL = { authorization: "Bearer internal-secret" };
const noCtx = undefined as never;
const params = (id: string) => ({ params: Promise.resolve({ id }) });

let store: MemoryStore;

function req(method: string, path: string, opts: { body?: unknown; host?: string; cookie?: string; headers?: Record<string, string> } = {}) {
  const cookie = [opts.host ? `e2e_host=${opts.host}` : "", opts.cookie ?? ""].filter(Boolean).join("; ");
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

async function setup(isTranscriptSaved: boolean) {
  const res = await meetings.POST(
    req("POST", "/api/meetings", { host: HOST_A, body: { title: "M", mode: "online", isTranscriptSaved } }),
    noCtx,
  );
  const m = (await res.json()).meeting;
  const joined = await token.POST(
    req("POST", "/api/token", { body: { code: m.joinCode, name: "Ayesha", lang: "ur", consent: true } }),
    noCtx,
  );
  const { participantId } = await joined.json();
  const cookie = joined.headers.get("set-cookie")!.split(";")[0];
  return { m, participantId, cookie };
}

function segment(participantId: string | null, overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    participantId,
    sourceLang: "ur",
    targetLang: "en",
    sourceText: "آج کی meeting",
    targetText: "Today's meeting",
    firstAudioMs: 1800,
    engine: "fake",
    spokenAt: "2027-01-01T10:00:00.000Z",
    ...overrides,
  };
}

async function postSegments(meetingId: string, segs: unknown[], headers: Record<string, string> = INTERNAL) {
  return segmentsRoute.POST(req("POST", "/api/internal/segments", { body: { meetingId, segments: segs }, headers }), noCtx);
}

beforeEach(() => {
  store = new MemoryStore();
  setBackendForTests({
    kind: "memory",
    store,
    auth: new FakeHostAuth(),
    livekit: new FakeLiveKitGateway(),
    guestSecret: "guest-secret",
    internalSecret: "internal-secret",
  });
  resetRateLimits();
});
afterEach(() => setBackendForTests(undefined));

describe("POST /api/internal/segments", () => {
  it("requires the internal secret", async () => {
    const { m, participantId } = await setup(true);
    expect((await postSegments(m.id, [segment(participantId)], {})).status).toBe(401);
    expect((await postSegments(m.id, [segment(participantId)], { authorization: "Bearer nope" })).status).toBe(401);
  });

  it("stores no text at all when transcripts are off, whatever the worker sends", async () => {
    const { m, participantId } = await setup(false);
    const res = await postSegments(m.id, [segment(participantId)]);
    expect(res.status).toBe(200);
    const [saved] = [...store.segments.values()];
    expect(saved.sourceText).toBeNull();
    expect(saved.targetText).toBeNull();
    expect(saved.firstAudioMs).toBe(1800);
    expect(JSON.stringify([...store.segments.values()])).not.toMatch(/آج کی|Today's/);
  });

  it("stores both texts when transcripts are on", async () => {
    const { m, participantId } = await setup(true);
    await postSegments(m.id, [segment(participantId)]);
    const [saved] = [...store.segments.values()];
    expect(saved.sourceText).toBe("آج کی meeting");
    expect(saved.targetText).toBe("Today's meeting");
    expect(saved.participantId).toBe(participantId);
  });

  it("is safe to send the same segment twice", async () => {
    const { m, participantId } = await setup(true);
    const s = segment(participantId);
    const first = await (await postSegments(m.id, [s])).json();
    const again = await postSegments(m.id, [s, segment(participantId)]);
    expect(again.status).toBe(200);
    expect(first.saved).toBe(1);
    expect((await again.json()).saved).toBe(1);
    expect(store.segments.size).toBe(2);
  });

  it("drops a speaker id that is not a participant of the meeting", async () => {
    const { m } = await setup(true);
    await postSegments(m.id, [segment("someone-else")]);
    expect([...store.segments.values()][0].participantId).toBeNull();
  });

  it("rejects unknown meetings and invalid segments", async () => {
    expect((await postSegments(randomUUID(), [segment(null)])).status).toBe(404);
    const { m } = await setup(true);
    expect((await postSegments(m.id, [segment(null, { sourceLang: "fr" })])).status).toBe(400);
    expect((await postSegments(m.id, [])).status).toBe(400);
  });
});

describe("POST /api/flags", () => {
  async function flag(body: unknown, cookie?: string) {
    return flags.POST(req("POST", "/api/flags", { body, cookie }), noCtx);
  }

  it("needs a guest cookie for the same meeting as the line", async () => {
    const a = await setup(true);
    const b = await setup(true);
    const s = segment(a.participantId);
    await postSegments(a.m.id, [s]);
    expect((await flag({ segmentId: s.id, reason: "meaning" })).status).toBe(401);
    expect((await flag({ segmentId: s.id, reason: "meaning" }, "lt_guest=forged.value")).status).toBe(401);
    expect((await flag({ segmentId: s.id, reason: "meaning" }, b.cookie)).status).toBe(403);
    expect(store.flags.size).toBe(0);
  });

  it("reports a line that is not saved yet, so the client can retry", async () => {
    const { cookie } = await setup(true);
    const res = await flag({ segmentId: randomUUID(), reason: "missing" }, cookie);
    expect(res.status).toBe(404);
  });

  it("records one flag per person per line, with correction when transcripts are on", async () => {
    const { m, participantId, cookie } = await setup(true);
    const s = segment(participantId);
    await postSegments(m.id, [s]);
    expect((await flag({ segmentId: s.id, reason: "meaning" }, cookie)).status).toBe(201);
    expect((await flag({ segmentId: s.id, reason: "name", correction: "  Education Department " }, cookie)).status).toBe(201);
    expect(store.flags.size).toBe(1);
    const [f] = [...store.flags.values()];
    expect(f).toMatchObject({ reason: "name", correction: "Education Department", participantId });
  });

  it("drops the correction text when transcripts are off", async () => {
    const { m, participantId, cookie } = await setup(false);
    const s = segment(participantId);
    await postSegments(m.id, [s]);
    await flag({ segmentId: s.id, reason: "meaning", correction: "they said Lahore" }, cookie);
    expect([...store.flags.values()][0].correction).toBeNull();
  });

  it("validates the reason", async () => {
    const { cookie } = await setup(true);
    expect((await flag({ segmentId: randomUUID(), reason: "rude" }, cookie)).status).toBe(400);
  });
});

describe("GET /api/meetings/[id]/export", () => {
  it("is for the meeting's own host only", async () => {
    const { m } = await setup(true);
    expect((await exportRoute.GET(req("GET", `/api/meetings/${m.id}/export`), params(m.id))).status).toBe(401);
    expect((await exportRoute.GET(req("GET", `/api/meetings/${m.id}/export`, { host: HOST_B }), params(m.id))).status).toBe(404);
  });

  it("downloads source, translation, languages, time and flags as CSV", async () => {
    const { m, participantId, cookie } = await setup(true);
    const s = segment(participantId, { targetText: "=HYPERLINK(\"http://evil\")" });
    await postSegments(m.id, [s]);
    await flags.POST(req("POST", "/api/flags", { body: { segmentId: s.id, reason: "meaning" }, cookie }), noCtx);
    const res = await exportRoute.GET(req("GET", `/api/meetings/${m.id}/export`, { host: HOST_A }), params(m.id));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/csv/);
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename=".+\.csv"/);
    const csv = (await res.text()).replace(/^\uFEFF/, "");
    const [header, row] = csv.trim().split("\r\n");
    expect(header).toBe("time_utc,speaker,source_language,source_text,target_language,translation,first_audio_ms,flags,corrections");
    expect(row).toContain("Ayesha");
    expect(row).toContain("آج کی meeting");
    expect(row).toContain("Wrong meaning");
    expect(row).toContain(`"'=HYPERLINK(""http://evil"")"`);
  });
});

describe("csvCell", () => {
  it("neutralises formulas and quotes when needed", () => {
    for (const bad of ["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"]) expect(csvCell(bad).replace(/^"/, "")).toMatch(/^'/);
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe("");
  });
});

describe("deleting a meeting", () => {
  it("removes participants, segments and flags with it", async () => {
    const { m, participantId, cookie } = await setup(true);
    const s = segment(participantId);
    await postSegments(m.id, [s]);
    await flags.POST(req("POST", "/api/flags", { body: { segmentId: s.id, reason: "audio" }, cookie }), noCtx);
    const other = await setup(true);
    await postSegments(other.m.id, [segment(other.participantId)]);

    const res = await meeting.DELETE(req("DELETE", `/api/meetings/${m.id}`, { host: HOST_A }), params(m.id));
    expect(res.status).toBe(204);
    expect(store.meetings.has(m.id)).toBe(false);
    expect([...store.participants.values()].some((p) => p.meetingId === m.id)).toBe(false);
    expect([...store.segments.values()].some((x) => x.meetingId === m.id)).toBe(false);
    expect(store.flags.size).toBe(0);
    // The other meeting is untouched.
    expect(store.segments.size).toBe(1);
  });
});
