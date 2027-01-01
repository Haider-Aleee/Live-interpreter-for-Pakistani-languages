/** In-memory MeetingStore for tests and the browser test server. Never used in production. */
import { randomUUID } from "node:crypto";
import {
  JoinCodeTakenError,
  type GlossaryTerm,
  type Meeting,
  type MeetingStore,
  type MeetingWithGlossary,
  type NewFlag,
  type NewMeeting,
  type NewSegment,
  type Participant,
  type TranscriptLine,
} from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

export class MemoryStore implements MeetingStore {
  meetings = new Map<string, Meeting>();
  glossaries = new Map<string, GlossaryTerm[]>();
  participants = new Map<string, Participant>();
  segments = new Map<string, NewSegment>();
  flags = new Map<string, NewFlag & { createdAt: string }>();

  async createMeeting(input: NewMeeting): Promise<MeetingWithGlossary> {
    if ([...this.meetings.values()].some((m) => m.joinCode === input.joinCode)) {
      throw new JoinCodeTakenError(input.joinCode);
    }
    const now = new Date();
    const meeting: Meeting = {
      id: randomUUID(),
      hostId: input.hostId,
      joinCode: input.joinCode,
      title: input.title,
      mode: input.mode,
      status: "open",
      isTranscriptSaved: input.isTranscriptSaved,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + DAY_MS).toISOString(),
      lastActiveAt: null,
      endedAt: null,
    };
    this.meetings.set(meeting.id, meeting);
    this.glossaries.set(meeting.id, [...input.glossary]);
    return { ...meeting, glossary: [...input.glossary] };
  }

  async listMeetings(hostId: string): Promise<Meeting[]> {
    return [...this.meetings.values()]
      .filter((m) => m.hostId === hostId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private owned(hostId: string, id: string): Meeting | null {
    const m = this.meetings.get(id);
    return m && m.hostId === hostId ? m : null;
  }

  async getMeetingForHost(hostId: string, id: string) {
    const m = this.owned(hostId, id);
    return m ? { ...m, glossary: [...(this.glossaries.get(id) ?? [])] } : null;
  }

  async setGlossary(hostId: string, id: string, glossary: GlossaryTerm[]) {
    if (!this.owned(hostId, id)) return false;
    this.glossaries.set(id, [...glossary]);
    return true;
  }

  async endMeeting(hostId: string, id: string, now: Date) {
    const m = this.owned(hostId, id);
    if (!m) return false;
    m.status = "ended";
    m.endedAt ??= now.toISOString();
    return true;
  }

  async deleteMeeting(hostId: string, id: string) {
    if (!this.owned(hostId, id)) return false;
    this.meetings.delete(id);
    this.glossaries.delete(id);
    for (const [pid, p] of this.participants) if (p.meetingId === id) this.participants.delete(pid);
    for (const [sid, s] of this.segments) {
      if (s.meetingId !== id) continue;
      this.segments.delete(sid);
      for (const [fid, f] of this.flags) if (f.segmentId === sid) this.flags.delete(fid);
    }
    return true;
  }

  async getMeetingByCode(code: string) {
    return [...this.meetings.values()].find((m) => m.joinCode === code) ?? null;
  }

  async getMeetingById(id: string) {
    const m = this.meetings.get(id);
    return m ? { ...m, glossary: [...(this.glossaries.get(id) ?? [])] } : null;
  }

  async touchMeeting(id: string, at: Date) {
    const m = this.meetings.get(id);
    if (m) m.lastActiveAt = at.toISOString();
  }

  async createParticipant(input: Omit<Participant, "id" | "joinedAt">) {
    const p: Participant = { ...input, id: randomUUID(), joinedAt: new Date().toISOString() };
    this.participants.set(p.id, p);
    return p;
  }

  async getParticipant(id: string) {
    return this.participants.get(id) ?? null;
  }

  async updateParticipant(id: string, patch: Pick<Participant, "displayName" | "lang">) {
    const p = this.participants.get(id);
    if (!p) return null;
    Object.assign(p, patch);
    return p;
  }

  async participantIds(meetingId: string) {
    return new Set([...this.participants.values()].filter((p) => p.meetingId === meetingId).map((p) => p.id));
  }

  async saveSegments(segments: NewSegment[]) {
    let added = 0;
    for (const s of segments) {
      if (this.segments.has(s.id)) continue;
      this.segments.set(s.id, { ...s });
      added++;
    }
    return added;
  }

  async getSegmentMeetingId(segmentId: string) {
    return this.segments.get(segmentId)?.meetingId ?? null;
  }

  async upsertFlag(flag: NewFlag) {
    this.flags.set(`${flag.segmentId}:${flag.participantId}`, { ...flag, createdAt: new Date().toISOString() });
  }

  async listTranscript(hostId: string, meetingId: string): Promise<TranscriptLine[] | null> {
    if (!this.owned(hostId, meetingId)) return null;
    return [...this.segments.values()]
      .filter((s) => s.meetingId === meetingId)
      .sort((a, b) => a.spokenAt.localeCompare(b.spokenAt))
      .map((s) => ({
        id: s.id,
        spokenAt: s.spokenAt,
        speakerName: s.participantId ? (this.participants.get(s.participantId)?.displayName ?? null) : null,
        sourceLang: s.sourceLang,
        targetLang: s.targetLang,
        sourceText: s.sourceText,
        targetText: s.targetText,
        firstAudioMs: s.firstAudioMs,
        flags: [...this.flags.values()]
          .filter((f) => f.segmentId === s.id)
          .map((f) => ({ reason: f.reason, correction: f.correction })),
      }));
  }
}
