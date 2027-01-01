/**
 * Supabase implementation of MeetingStore. Server only: uses the secret key,
 * which bypasses row-level security, so every host query filters by host_id
 * explicitly. Callers must check permission before calling.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { LangCode } from "../languages";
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

interface MeetingRow {
  id: string;
  host_id: string;
  join_code: string;
  title: string;
  mode: Meeting["mode"];
  status: Meeting["status"];
  is_transcript_saved: boolean;
  created_at: string;
  expires_at: string;
  last_active_at: string | null;
  ended_at: string | null;
}

interface ParticipantRow {
  id: string;
  meeting_id: string;
  display_name: string;
  lang: LangCode;
  is_host: boolean;
  consented_at: string;
  joined_at: string;
}

const MEETING_COLUMNS =
  "id, host_id, join_code, title, mode, status, is_transcript_saved, created_at, expires_at, last_active_at, ended_at";
const PARTICIPANT_COLUMNS =
  "id, meeting_id, display_name, lang, is_host, consented_at, joined_at";

function toMeeting(r: MeetingRow): Meeting {
  return {
    id: r.id,
    hostId: r.host_id,
    joinCode: r.join_code,
    title: r.title,
    mode: r.mode,
    status: r.status,
    isTranscriptSaved: r.is_transcript_saved,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    lastActiveAt: r.last_active_at,
    endedAt: r.ended_at,
  };
}

function toParticipant(r: ParticipantRow): Participant {
  return {
    id: r.id,
    meetingId: r.meeting_id,
    displayName: r.display_name,
    lang: r.lang,
    isHost: r.is_host,
    consentedAt: r.consented_at,
    joinedAt: r.joined_at,
  };
}

function fail(op: string, error: { code?: string; message: string } | null): never {
  // Messages from PostgREST describe the query, never row contents.
  throw new Error(`supabase ${op} failed: ${error?.code ?? ""} ${error?.message ?? ""}`.trim());
}

export class SupabaseStore implements MeetingStore {
  private db: SupabaseClient;

  constructor(url: string, secretKey: string) {
    this.db = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }

  private async glossaryFor(meetingId: string): Promise<GlossaryTerm[]> {
    const { data, error } = await this.db
      .from("glossary_terms")
      .select("source, target")
      .eq("meeting_id", meetingId)
      .order("position");
    if (error) fail("read glossary", error);
    return (data ?? []).map((t) => ({ source: t.source, target: t.target }));
  }

  private async writeGlossary(meetingId: string, glossary: GlossaryTerm[]) {
    const del = await this.db.from("glossary_terms").delete().eq("meeting_id", meetingId);
    if (del.error) fail("clear glossary", del.error);
    if (glossary.length === 0) return;
    const ins = await this.db.from("glossary_terms").insert(
      glossary.map((t, i) => ({
        meeting_id: meetingId,
        source: t.source,
        target: t.target,
        position: i,
      })),
    );
    if (ins.error) fail("write glossary", ins.error);
  }

  async createMeeting(input: NewMeeting): Promise<MeetingWithGlossary> {
    const { data, error } = await this.db
      .from("meetings")
      .insert({
        host_id: input.hostId,
        join_code: input.joinCode,
        title: input.title,
        mode: input.mode,
        is_transcript_saved: input.isTranscriptSaved,
      })
      .select(MEETING_COLUMNS)
      .single<MeetingRow>();
    if (error?.code === "23505") throw new JoinCodeTakenError(input.joinCode);
    if (error || !data) fail("create meeting", error);
    try {
      await this.writeGlossary(data.id, input.glossary);
    } catch (e) {
      // No multi-statement transactions over the REST API: undo the meeting.
      await this.db.from("meetings").delete().eq("id", data.id);
      throw e;
    }
    return { ...toMeeting(data), glossary: input.glossary };
  }

  async listMeetings(hostId: string): Promise<Meeting[]> {
    const { data, error } = await this.db
      .from("meetings")
      .select(MEETING_COLUMNS)
      .eq("host_id", hostId)
      .order("created_at", { ascending: false })
      .limit(200)
      .returns<MeetingRow[]>();
    if (error) fail("list meetings", error);
    return (data ?? []).map(toMeeting);
  }

  async getMeetingForHost(hostId: string, id: string) {
    const { data, error } = await this.db
      .from("meetings")
      .select(MEETING_COLUMNS)
      .eq("id", id)
      .eq("host_id", hostId)
      .maybeSingle<MeetingRow>();
    if (error) fail("read meeting", error);
    if (!data) return null;
    return { ...toMeeting(data), glossary: await this.glossaryFor(id) };
  }

  async setGlossary(hostId: string, id: string, glossary: GlossaryTerm[]) {
    if (!(await this.getMeetingForHost(hostId, id))) return false;
    await this.writeGlossary(id, glossary);
    return true;
  }

  async endMeeting(hostId: string, id: string, now: Date) {
    const { data, error } = await this.db
      .from("meetings")
      .update({ status: "ended", ended_at: now.toISOString() })
      .eq("id", id)
      .eq("host_id", hostId)
      .select("id");
    if (error) fail("end meeting", error);
    return (data ?? []).length > 0;
  }

  async deleteMeeting(hostId: string, id: string) {
    // on delete cascade removes participants, glossary, segments and flags.
    const { data, error } = await this.db
      .from("meetings")
      .delete()
      .eq("id", id)
      .eq("host_id", hostId)
      .select("id");
    if (error) fail("delete meeting", error);
    return (data ?? []).length > 0;
  }

  async getMeetingByCode(code: string) {
    const { data, error } = await this.db
      .from("meetings")
      .select(MEETING_COLUMNS)
      .eq("join_code", code)
      .maybeSingle<MeetingRow>();
    if (error) fail("read meeting by code", error);
    return data ? toMeeting(data) : null;
  }

  async getMeetingById(id: string) {
    const { data, error } = await this.db
      .from("meetings")
      .select(MEETING_COLUMNS)
      .eq("id", id)
      .maybeSingle<MeetingRow>();
    if (error) fail("read meeting", error);
    if (!data) return null;
    return { ...toMeeting(data), glossary: await this.glossaryFor(id) };
  }

  async touchMeeting(id: string, at: Date) {
    const { error } = await this.db
      .from("meetings")
      .update({ last_active_at: at.toISOString() })
      .eq("id", id);
    if (error) fail("touch meeting", error);
  }

  async createParticipant(input: Omit<Participant, "id" | "joinedAt">) {
    const { data, error } = await this.db
      .from("participants")
      .insert({
        meeting_id: input.meetingId,
        display_name: input.displayName,
        lang: input.lang,
        is_host: input.isHost,
        consented_at: input.consentedAt,
      })
      .select(PARTICIPANT_COLUMNS)
      .single<ParticipantRow>();
    if (error || !data) fail("create participant", error);
    return toParticipant(data);
  }

  async getParticipant(id: string) {
    const { data, error } = await this.db
      .from("participants")
      .select(PARTICIPANT_COLUMNS)
      .eq("id", id)
      .maybeSingle<ParticipantRow>();
    if (error) fail("read participant", error);
    return data ? toParticipant(data) : null;
  }

  async participantIds(meetingId: string) {
    const { data, error } = await this.db.from("participants").select("id").eq("meeting_id", meetingId);
    if (error) fail("list participants", error);
    return new Set((data ?? []).map((r) => r.id as string));
  }

  async saveSegments(segments: NewSegment[]) {
    if (segments.length === 0) return 0;
    const { data, error } = await this.db
      .from("segments")
      .upsert(
        segments.map((s) => ({
          id: s.id,
          meeting_id: s.meetingId,
          participant_id: s.participantId,
          source_lang: s.sourceLang,
          target_lang: s.targetLang,
          source_text: s.sourceText,
          target_text: s.targetText,
          first_audio_ms: s.firstAudioMs,
          engine: s.engine,
          spoken_at: s.spokenAt,
        })),
        { onConflict: "id", ignoreDuplicates: true },
      )
      .select("id");
    if (error) fail("save segments", error);
    return (data ?? []).length;
  }

  async getSegmentMeetingId(segmentId: string) {
    const { data, error } = await this.db
      .from("segments")
      .select("meeting_id")
      .eq("id", segmentId)
      .maybeSingle<{ meeting_id: string }>();
    if (error) fail("read segment", error);
    return data?.meeting_id ?? null;
  }

  async upsertFlag(flag: NewFlag) {
    const { error } = await this.db.from("flags").upsert(
      {
        segment_id: flag.segmentId,
        participant_id: flag.participantId,
        reason: flag.reason,
        correction: flag.correction,
        created_at: new Date().toISOString(),
      },
      { onConflict: "segment_id,participant_id" },
    );
    if (error) fail("save flag", error);
  }

  async listTranscript(hostId: string, meetingId: string): Promise<TranscriptLine[] | null> {
    const owner = await this.db
      .from("meetings")
      .select("id")
      .eq("id", meetingId)
      .eq("host_id", hostId)
      .maybeSingle();
    if (owner.error) fail("read meeting", owner.error);
    if (!owner.data) return null;
    const { data, error } = await this.db
      .from("segments")
      .select(
        "id, spoken_at, source_lang, target_lang, source_text, target_text, first_audio_ms, participant:participants(display_name), flags(reason, correction)",
      )
      .eq("meeting_id", meetingId)
      .order("spoken_at")
      .limit(5000);
    if (error) fail("read transcript", error);
    type Row = {
      id: string;
      spoken_at: string;
      source_lang: LangCode;
      target_lang: LangCode;
      source_text: string | null;
      target_text: string | null;
      first_audio_ms: number | null;
      participant: { display_name: string } | { display_name: string }[] | null;
      flags: { reason: TranscriptLine["flags"][number]["reason"]; correction: string | null }[] | null;
    };
    return ((data ?? []) as unknown as Row[]).map((r) => {
      const p = Array.isArray(r.participant) ? r.participant[0] : r.participant;
      return {
        id: r.id,
        spokenAt: r.spoken_at,
        speakerName: p?.display_name ?? null,
        sourceLang: r.source_lang,
        targetLang: r.target_lang,
        sourceText: r.source_text,
        targetText: r.target_text,
        firstAudioMs: r.first_audio_ms,
        flags: r.flags ?? [],
      };
    });
  }

  async updateParticipant(id: string, patch: Pick<Participant, "displayName" | "lang">) {
    const { data, error } = await this.db
      .from("participants")
      .update({ display_name: patch.displayName, lang: patch.lang })
      .eq("id", id)
      .select(PARTICIPANT_COLUMNS)
      .maybeSingle<ParticipantRow>();
    if (error) fail("update participant", error);
    return data ? toParticipant(data) : null;
  }
}
