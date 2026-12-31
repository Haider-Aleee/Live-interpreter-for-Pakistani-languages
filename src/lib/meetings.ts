/**
 * Meeting rules, independent of HTTP: create, join, end, delete.
 * Route handlers parse requests, call these, and turn results into responses.
 */
import type { Backend } from "./backend";
import { MAX_PARTICIPANTS } from "./config";
import { JoinCodeTakenError, isMeetingOpen, type Meeting, type Participant } from "./data/types";
import type { Host } from "./auth";
import type { GuestSession } from "./guest-session";
import { generateJoinCode } from "./join-code";
import { isPunjabiEnabled } from "./languages";
import type { CreateMeetingInput, JoinRequest } from "./schemas";
import type { ErrorCode } from "./http";

export type Failure = { ok: false; status: number; code: ErrorCode; message: string };
const failure = (status: number, code: ErrorCode, message: string): Failure => ({
  ok: false,
  status,
  code,
  message,
});

export async function createMeeting(b: Backend, host: Host, input: CreateMeetingInput) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await b.store.createMeeting({
        hostId: host.id,
        joinCode: generateJoinCode(),
        title: input.title,
        mode: input.mode,
        isTranscriptSaved: input.isTranscriptSaved,
        glossary: input.glossary,
      });
    } catch (e) {
      if (!(e instanceof JoinCodeTakenError)) throw e;
    }
  }
  throw new Error("could not allocate a unique join code");
}

/** What the join screen may show before anyone joins. */
export interface JoinInfo {
  code: string;
  title: string;
  mode: Meeting["mode"];
  isTranscriptSaved: boolean;
  isOpen: boolean;
}

export async function getJoinInfo(b: Backend, code: string): Promise<JoinInfo | null> {
  const m = await b.store.getMeetingByCode(code);
  if (!m) return null;
  return {
    code: m.joinCode,
    title: m.title,
    mode: m.mode,
    isTranscriptSaved: m.isTranscriptSaved,
    isOpen: isMeetingOpen(m),
  };
}

export interface JoinSuccess {
  ok: true;
  token: string;
  serverUrl: string;
  participant: Participant;
  meeting: Pick<Meeting, "id" | "title" | "mode" | "isTranscriptSaved" | "joinCode">;
  isHost: boolean;
}

export async function joinMeeting(
  b: Backend,
  req: JoinRequest,
  ctx: { host: Host | null; guest: GuestSession | null; now?: Date },
): Promise<JoinSuccess | Failure> {
  const now = ctx.now ?? new Date();
  const meeting = await b.store.getMeetingByCode(req.code);
  if (!meeting) return failure(404, "not_found", "No meeting has this code");
  if (!isMeetingOpen(meeting, now)) return failure(410, "meeting_ended", "This meeting has ended");
  if (req.lang === "pa" && !isPunjabiEnabled()) {
    return failure(400, "bad_request", "Punjabi is not available yet");
  }

  const isHost = ctx.host?.id === meeting.hostId;

  // Rejoining from the same browser keeps the same participant (and identity).
  let participant: Participant | null = null;
  if (ctx.guest && ctx.guest.meetingId === meeting.id) {
    const existing = await b.store.getParticipant(ctx.guest.participantId);
    if (existing && existing.meetingId === meeting.id) participant = existing;
  }

  const others = await b.livekit.countPeople(meeting.id, participant?.id);
  if (others >= MAX_PARTICIPANTS) {
    return failure(409, "meeting_full", `This meeting is full (${MAX_PARTICIPANTS} people)`);
  }

  if (participant) {
    participant =
      (await b.store.updateParticipant(participant.id, {
        displayName: req.name,
        lang: req.lang,
      })) ?? participant;
  } else {
    participant = await b.store.createParticipant({
      meetingId: meeting.id,
      displayName: req.name,
      lang: req.lang,
      isHost,
      consentedAt: now.toISOString(),
    });
  }

  const token = await b.livekit.mintToken({
    room: meeting.id,
    identity: participant.id,
    name: participant.displayName,
    lang: participant.lang,
  });

  return {
    ok: true,
    token,
    serverUrl: b.livekit.serverUrl,
    participant,
    isHost,
    meeting: {
      id: meeting.id,
      title: meeting.title,
      mode: meeting.mode,
      isTranscriptSaved: meeting.isTranscriptSaved,
      joinCode: meeting.joinCode,
    },
  };
}

export async function endMeeting(b: Backend, host: Host, id: string): Promise<boolean> {
  const ok = await b.store.endMeeting(host.id, id, new Date());
  if (ok) await b.livekit.deleteRoom(id);
  return ok;
}

export async function deleteMeeting(b: Backend, host: Host, id: string): Promise<boolean> {
  const ok = await b.store.deleteMeeting(host.id, id);
  if (ok) await b.livekit.deleteRoom(id);
  return ok;
}
