/**
 * Segments, flags and the CSV export. The transcript setting is enforced here,
 * on the server: when a meeting does not save transcripts, no text is stored,
 * whatever the worker sends (BUILD_PROMPT §7).
 */
import type { Backend } from "./backend";
import type { TranscriptLine } from "./data/types";
import type { GuestSession } from "./guest-session";
import type { Failure } from "./meetings";
import type { FlagInput, SegmentBatch } from "./schemas";

const failure = (status: number, code: Failure["code"], message: string): Failure => ({
  ok: false,
  status,
  code,
  message,
});

export async function saveSegmentBatch(
  b: Backend,
  batch: SegmentBatch,
): Promise<{ ok: true; saved: number } | Failure> {
  const meeting = await b.store.getMeetingById(batch.meetingId);
  if (!meeting) return failure(404, "not_found", "Meeting not found");
  const keepText = meeting.isTranscriptSaved;
  const members = await b.store.participantIds(meeting.id);
  const saved = await b.store.saveSegments(
    batch.segments.map((s) => ({
      id: s.id,
      meetingId: meeting.id,
      participantId: s.participantId && members.has(s.participantId) ? s.participantId : null,
      sourceLang: s.sourceLang,
      targetLang: s.targetLang,
      sourceText: keepText ? s.sourceText : null,
      targetText: keepText ? s.targetText : null,
      firstAudioMs: s.firstAudioMs,
      engine: s.engine,
      spokenAt: s.spokenAt,
    })),
  );
  return { ok: true, saved };
}

export async function submitFlag(
  b: Backend,
  guest: GuestSession | null,
  input: FlagInput,
): Promise<{ ok: true } | Failure> {
  if (!guest) return failure(401, "unauthorized", "Join the meeting first");
  const participant = await b.store.getParticipant(guest.participantId);
  if (!participant || participant.meetingId !== guest.meetingId) {
    return failure(401, "unauthorized", "Join the meeting first");
  }
  const meetingId = await b.store.getSegmentMeetingId(input.segmentId);
  // The line may not be saved yet: the client retries briefly.
  if (!meetingId) return failure(404, "not_found", "That line is not saved yet");
  if (meetingId !== guest.meetingId) return failure(403, "forbidden", "That line is from another meeting");
  const meeting = await b.store.getMeetingById(meetingId);
  await b.store.upsertFlag({
    segmentId: input.segmentId,
    participantId: participant.id,
    reason: input.reason,
    // A correction is free text about what was said: kept only if transcripts are saved.
    correction: meeting?.isTranscriptSaved ? input.correction : null,
  });
  return { ok: true };
}

/** Neutralise spreadsheet formulas: cells starting with = + - @ tab or CR get a leading quote. */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export const FLAG_LABELS: Record<string, string> = {
  meaning: "Wrong meaning",
  missing: "Something missing",
  name: "Name or number wrong",
  audio: "Sound problem",
};

export function transcriptCsv(lines: TranscriptLine[]): string {
  const header = [
    "time_utc",
    "speaker",
    "source_language",
    "source_text",
    "target_language",
    "translation",
    "first_audio_ms",
    "flags",
    "corrections",
  ];
  const rows = lines.map((l) => [
    l.spokenAt,
    l.speakerName ?? "",
    l.sourceLang,
    l.sourceText ?? "",
    l.targetLang,
    l.targetText ?? "",
    l.firstAudioMs ?? "",
    l.flags.map((f) => FLAG_LABELS[f.reason] ?? f.reason).join("; "),
    l.flags
      .map((f) => f.correction)
      .filter(Boolean)
      .join("; "),
  ]);
  // UTF-8 BOM so spreadsheet apps read Urdu correctly.
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
