/**
 * Route handlers with the in-memory backend: permissions, join flow, limits.
 * BUILD_PROMPT Phase 3: a guest cannot reach host routes; one host cannot read another's data.
 */
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { AccessToken } from "livekit-server-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeHostAuth } from "@/lib/auth";
import { setBackendForTests, type Backend } from "@/lib/backend";
import { MemoryStore } from "@/lib/data/memory-store";
import { FakeLiveKitGateway } from "@/lib/livekit";
import { resetRateLimits } from "@/lib/rate-limit";
import * as meetings from "./meetings/route";
import * as meeting from "./meetings/[id]/route";
import * as token from "./token/route";
import * as internal from "./internal/meetings/[id]/route";
import * as webhook from "./webhooks/livekit/route";

const HOST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const HOST_B = "bbbbbbbb-0000-4000-8000-000000000002";

let store: MemoryStore;
let livekit: FakeLiveKitGateway;

function req(
  method: string,
  path: string,
  { body, host, cookie, headers }: { body?: unknown; host?: string; cookie?: string; headers?: Record<string, string> } = {},
) {
  const cookies = [host ? `e2e_host=${host}` : "", cookie ?? ""].filter(Boolean).join("; ");
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookies ? { cookie: cookies } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const noCtx = undefined as never;

async function createAs(host: string, extra: Record<string, unknown> = {}) {
  const res = await meetings.POST(
    req("POST", "/api/meetings", {
      host,
      body: { title: "Budget", mode: "online", glossary: [{ source: "BISP", target: "BISP" }], ...extra },
    }),
    noCtx,
  );
  expect(res.status).toBe(201);
  return (await res.json()).meeting;
}

async function join(code: string, body: Record<string, unknown> = {}, opts: { cookie?: string; host?: string } = {}) {
  return token.POST(
    req("POST", "/api/token", { body: { code, name: "Guest", lang: "en", consent: true, ...body }, ...opts }),
    noCtx,
  );
}

function jwtPayload(jwt: string) {
  return JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"));
}

beforeEach(() => {
  store = new MemoryStore();
  livekit = new FakeLiveKitGateway();
  const backend: Backend = {
    kind: "memory",
    store,
    auth: new FakeHostAuth(),
    livekit,
    guestSecret: "guest-secret",
    internalSecret: "internal-secret",
  };
  setBackendForTests(backend);
  resetRateLimits();
  delete process.env.NEXT_PUBLIC_ENABLE_PUNJABI;
});
afterEach(() => setBackendForTests(undefined));

describe("host routes", () => {
  it("refuse guests", async () => {
    const id = (await createAs(HOST_A)).id;
    expect((await meetings.GET(req("GET", "/api/meetings"), noCtx)).status).toBe(401);
    expect((await meetings.POST(req("POST", "/api/meetings", { body: { title: "x", mode: "room" } }), noCtx)).status).toBe(401);
    expect((await meeting.GET(req("GET", `/api/meetings/${id}`), params(id))).status).toBe(401);
    expect((await meeting.PATCH(req("PATCH", `/api/meetings/${id}`, { body: { status: "ended" } }), params(id))).status).toBe(401);
    expect((await meeting.DELETE(req("DELETE", `/api/meetings/${id}`), params(id))).status).toBe(401);
    expect(store.meetings.get(id)?.status).toBe("open");
  });

  it("refuse a forged guest cookie as host credentials", async () => {
    const id = (await createAs(HOST_A)).id;
    const res = await meeting.GET(req("GET", `/api/meetings/${id}`, { cookie: "e2e_host=not-a-uuid" }), params(id));
    expect(res.status).toBe(401);
  });

  it("keep one host's meetings from another host", async () => {
    const m = await createAs(HOST_A);
    const list = await (await meetings.GET(req("GET", "/api/meetings", { host: HOST_B }), noCtx)).json();
    expect(list.meetings).toEqual([]);
    expect((await meeting.GET(req("GET", `/api/meetings/${m.id}`, { host: HOST_B }), params(m.id))).status).toBe(404);
    expect(
      (await meeting.PATCH(req("PATCH", `/api/meetings/${m.id}`, { host: HOST_B, body: { status: "ended" } }), params(m.id))).status,
    ).toBe(404);
    expect((await meeting.DELETE(req("DELETE", `/api/meetings/${m.id}`, { host: HOST_B }), params(m.id))).status).toBe(404);
    expect(store.meetings.get(m.id)?.status).toBe("open");
  });

  it("create, read and list own meetings", async () => {
    const m = await createAs(HOST_A, { isTranscriptSaved: true, mode: "room" });
    expect(m.joinCode).toMatch(/^[23456789A-HJKMNP-Z]{10}$/);
    expect(m.isTranscriptSaved).toBe(true);
    const got = await (await meeting.GET(req("GET", `/api/meetings/${m.id}`, { host: HOST_A }), params(m.id))).json();
    expect(got.meeting.glossary).toEqual([{ source: "BISP", target: "BISP" }]);
    const list = await (await meetings.GET(req("GET", "/api/meetings", { host: HOST_A }), noCtx)).json();
    expect(list.meetings.map((x: { id: string }) => x.id)).toEqual([m.id]);
  });

  it("return consistent JSON errors for bad input", async () => {
    const res = await meetings.POST(req("POST", "/api/meetings", { host: HOST_A, body: { title: "", mode: "x" } }), noCtx);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("bad_request");
    expect(body.error.issues.length).toBeGreaterThan(0);
    const notJson = await meetings.POST(req("POST", "/api/meetings", { host: HOST_A, body: "{" }), noCtx);
    expect(notJson.status).toBe(400);
  });

  it("edit the glossary", async () => {
    const m = await createAs(HOST_A);
    const res = await meeting.PATCH(
      req("PATCH", `/api/meetings/${m.id}`, { host: HOST_A, body: { glossary: [{ source: "a", target: "b" }] } }),
      params(m.id),
    );
    expect((await res.json()).meeting.glossary).toEqual([{ source: "a", target: "b" }]);
  });

  it("end a meeting: closes the LiveKit room and stops new joins", async () => {
    const m = await createAs(HOST_A);
    const res = await meeting.PATCH(req("PATCH", `/api/meetings/${m.id}`, { host: HOST_A, body: { status: "ended" } }), params(m.id));
    expect((await res.json()).meeting.status).toBe("ended");
    expect(livekit.deleted).toContain(m.id);
    const j = await join(m.joinCode);
    expect(j.status).toBe(410);
    expect((await j.json()).error.code).toBe("meeting_ended");
  });

  it("delete a meeting and everything attached to it", async () => {
    const m = await createAs(HOST_A);
    await join(m.joinCode);
    expect(store.participants.size).toBe(1);
    const res = await meeting.DELETE(req("DELETE", `/api/meetings/${m.id}`, { host: HOST_A }), params(m.id));
    expect(res.status).toBe(204);
    expect(store.meetings.size).toBe(0);
    expect(store.participants.size).toBe(0);
    expect(livekit.deleted).toContain(m.id);
  });
});

describe("POST /api/token", () => {
  it("records the participant, sets the guest cookie and returns a scoped token", async () => {
    const m = await createAs(HOST_A);
    const res = await join(m.joinCode.toLowerCase(), { name: "Ayesha", lang: "ur" });
    expect(res.status).toBe(200);
    const body = await res.json();
    const p = store.participants.get(body.participantId)!;
    expect(p).toMatchObject({ meetingId: m.id, displayName: "Ayesha", lang: "ur", isHost: false });
    expect(p.consentedAt).toBeTruthy();

    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/lt_guest=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=lax/i);

    const claims = jwtPayload(body.token);
    expect(claims.sub).toBe(body.participantId);
    expect(claims.name).toBe("Ayesha");
    expect(claims.attributes).toEqual({ lang: "ur" });
    expect(claims.video.room).toBe(m.id);
    expect(claims.video.roomJoin).toBe(true);
    expect(claims.video.roomAdmin).toBeUndefined();
    expect(claims.video.canUpdateOwnMetadata).toBe(true);
    expect(claims.exp - claims.nbf).toBeLessThanOrEqual(600);
    expect(claims.roomConfig.agents[0].agentName).toBe("meeting-interpreter");
    expect(JSON.stringify(body)).not.toMatch(/secret/i);
  });

  it("keeps the same participant when the same browser rejoins", async () => {
    const m = await createAs(HOST_A);
    const first = await join(m.joinCode);
    const cookie = first.headers.get("set-cookie")!.split(";")[0];
    const again = await join(m.joinCode, { name: "Renamed" }, { cookie });
    const a = await first.json();
    const b = await again.json();
    expect(b.participantId).toBe(a.participantId);
    expect(store.participants.size).toBe(1);
    expect(store.participants.get(a.participantId)?.displayName).toBe("Renamed");
  });

  it("ignores a guest cookie from another meeting", async () => {
    const m1 = await createAs(HOST_A);
    const m2 = await createAs(HOST_A);
    const cookie = (await join(m1.joinCode)).headers.get("set-cookie")!.split(";")[0];
    const res = await join(m2.joinCode, {}, { cookie });
    expect(store.participants.get((await res.json()).participantId)?.meetingId).toBe(m2.id);
  });

  it("marks the meeting's own host as host", async () => {
    const m = await createAs(HOST_A);
    const res = await join(m.joinCode, {}, { host: HOST_A });
    expect((await res.json()).isHost).toBe(true);
    const other = await join(m.joinCode, {}, { host: HOST_B });
    expect((await other.json()).isHost).toBe(false);
  });

  it("enforces the five-person limit on the server", async () => {
    const m = await createAs(HOST_A);
    livekit.people.set(m.id, new Set(["a", "b", "c", "d", "e"]));
    const res = await join(m.joinCode);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("meeting_full");
    expect(store.participants.size).toBe(0);
  });

  it("lets someone already in a full meeting rejoin", async () => {
    const m = await createAs(HOST_A);
    const first = await join(m.joinCode);
    const { participantId } = await first.json();
    const cookie = first.headers.get("set-cookie")!.split(";")[0];
    livekit.people.set(m.id, new Set([participantId, "b", "c", "d", "e"]));
    expect((await join(m.joinCode, {}, { cookie })).status).toBe(200);
  });

  it("requires consent, a known code, and an available language", async () => {
    const m = await createAs(HOST_A);
    expect((await join(m.joinCode, { consent: false })).status).toBe(400);
    expect((await join("ZZZZZZZZZZ")).status).toBe(404);
    expect((await join(m.joinCode, { lang: "pa" })).status).toBe(400);
    process.env.NEXT_PUBLIC_ENABLE_PUNJABI = "true";
    expect((await join(m.joinCode, { lang: "pa" })).status).toBe(200);
  });

  it("refuses expired meetings", async () => {
    const m = await createAs(HOST_A);
    store.meetings.get(m.id)!.expiresAt = new Date(Date.now() - 1000).toISOString();
    expect((await join(m.joinCode)).status).toBe(410);
  });

  it("is rate limited", async () => {
    const m = await createAs(HOST_A);
    let last = 200;
    for (let i = 0; i < 21; i++) last = (await join(m.joinCode)).status;
    expect(last).toBe(429);
  });
});

describe("internal API", () => {
  it("requires the internal secret", async () => {
    const m = await createAs(HOST_A);
    const path = `/api/internal/meetings/${m.id}`;
    expect((await internal.GET(req("GET", path), params(m.id))).status).toBe(401);
    expect(
      (await internal.GET(req("GET", path, { headers: { authorization: "Bearer wrong" } }), params(m.id))).status,
    ).toBe(401);
    const ok = await internal.GET(req("GET", path, { headers: { authorization: "Bearer internal-secret" } }), params(m.id));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      id: m.id,
      mode: "online",
      status: "open",
      saveTranscript: false,
      glossary: [{ source: "BISP", target: "BISP" }],
    });
  });
});

describe("LiveKit webhook", () => {
  function signed(body: string) {
    const at = new AccessToken("devkey", "fake-livekit-secret-for-tests-only-0123456789");
    at.sha256 = createHash("sha256").update(body).digest("base64");
    return at.toJwt();
  }

  it("rejects an unsigned request", async () => {
    const res = await webhook.POST(req("POST", "/api/webhooks/livekit", { body: "{}" }), noCtx);
    expect(res.status).toBe(401);
  });

  it("records activity for a signed event, without ending the meeting", async () => {
    const m = await createAs(HOST_A);
    const body = JSON.stringify({ event: "room_finished", room: { name: m.id }, id: "e1", createdAt: "1" });
    const res = await webhook.POST(
      req("POST", "/api/webhooks/livekit", { body, headers: { authorization: await signed(body) } }),
      noCtx,
    );
    expect(res.status).toBe(204);
    expect(store.meetings.get(m.id)?.lastActiveAt).toBeTruthy();
    expect(store.meetings.get(m.id)?.status).toBe("open");
  });
});
