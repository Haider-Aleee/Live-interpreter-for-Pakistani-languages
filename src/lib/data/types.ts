/**
 * The data-store contract. Route handlers and pages use only this interface;
 * `backend.ts` picks the implementation (Supabase, or in-memory for tests), so
 * the database can change without touching the rest of the app.
 *
 * Every host-facing method takes the host's id and returns null / false for a
 * meeting the host does not own, so ownership is checked in one place.
 */
import type { LangCode } from "../languages";

export type MeetingMode = "online" | "room";
export type MeetingStatus = "open" | "ended";

export interface GlossaryTerm {
  source: string;
  target: string;
}

export interface Meeting {
  id: string;
  hostId: string;
  joinCode: string;
  title: string;
  mode: MeetingMode;
  status: MeetingStatus;
  isTranscriptSaved: boolean;
  createdAt: string;
  expiresAt: string;
  lastActiveAt: string | null;
  endedAt: string | null;
}

export interface MeetingWithGlossary extends Meeting {
  glossary: GlossaryTerm[];
}

export interface Participant {
  id: string;
  meetingId: string;
  displayName: string;
  lang: LangCode;
  isHost: boolean;
  consentedAt: string;
  joinedAt: string;
}

export interface NewMeeting {
  hostId: string;
  joinCode: string;
  title: string;
  mode: MeetingMode;
  isTranscriptSaved: boolean;
  glossary: GlossaryTerm[];
}

export type FlagReason = "meaning" | "missing" | "name" | "audio";

export interface NewSegment {
  id: string;
  meetingId: string;
  participantId: string | null;
  sourceLang: LangCode;
  targetLang: LangCode;
  sourceText: string | null;
  targetText: string | null;
  firstAudioMs: number | null;
  engine: string;
  spokenAt: string;
}

export interface NewFlag {
  segmentId: string;
  participantId: string;
  reason: FlagReason;
  correction: string | null;
}

export interface TranscriptLine {
  id: string;
  spokenAt: string;
  speakerName: string | null;
  sourceLang: LangCode;
  targetLang: LangCode;
  sourceText: string | null;
  targetText: string | null;
  firstAudioMs: number | null;
  flags: { reason: FlagReason; correction: string | null }[];
}

export class JoinCodeTakenError extends Error {}

export interface MeetingStore {
  createMeeting(input: NewMeeting): Promise<MeetingWithGlossary>;
  listMeetings(hostId: string): Promise<Meeting[]>;
  getMeetingForHost(hostId: string, id: string): Promise<MeetingWithGlossary | null>;
  setGlossary(hostId: string, id: string, glossary: GlossaryTerm[]): Promise<boolean>;
  endMeeting(hostId: string, id: string, now: Date): Promise<boolean>;
  deleteMeeting(hostId: string, id: string): Promise<boolean>;

  // Unauthenticated lookups, for the join flow, webhooks and the worker.
  getMeetingByCode(code: string): Promise<Meeting | null>;
  getMeetingById(id: string): Promise<MeetingWithGlossary | null>;
  touchMeeting(id: string, at: Date): Promise<void>;

  createParticipant(input: Omit<Participant, "id" | "joinedAt">): Promise<Participant>;
  getParticipant(id: string): Promise<Participant | null>;
  updateParticipant(
    id: string,
    patch: Pick<Participant, "displayName" | "lang">,
  ): Promise<Participant | null>;
  participantIds(meetingId: string): Promise<Set<string>>;

  // Segments and flags. Callers enforce the transcript setting before saving.
  /** Saves new segments; ids already saved are left unchanged. Returns how many were new. */
  saveSegments(segments: NewSegment[]): Promise<number>;
  /** The meeting a segment belongs to, or null if it is not saved (yet). */
  getSegmentMeetingId(segmentId: string): Promise<string | null>;
  /** One flag per (segment, participant); a second flag replaces the first. */
  upsertFlag(flag: NewFlag): Promise<void>;
  /** The host's own meeting transcript, oldest first, or null if not theirs. */
  listTranscript(hostId: string, meetingId: string): Promise<TranscriptLine[] | null>;
}

export function isMeetingOpen(m: Meeting, now = new Date()): boolean {
  return m.status === "open" && new Date(m.expiresAt).getTime() > now.getTime();
}
