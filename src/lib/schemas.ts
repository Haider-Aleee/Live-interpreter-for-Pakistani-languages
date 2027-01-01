/** Zod schemas for every request body (BUILD_PROMPT §7). */
import { z } from "zod";
import { JOIN_CODE_PATTERN, normaliseJoinCode } from "./join-code";
import { LANG_CODES } from "./languages";

// Remove control characters and collapse whitespace in short user text.
const cleanText = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " "))
    .transform((s) => s.replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1).max(max));

export const langSchema = z.enum(LANG_CODES);

export const glossaryTermSchema = z.object({
  source: cleanText(80),
  target: cleanText(80),
});

export const glossarySchema = z.array(glossaryTermSchema).max(50);

export const createMeetingSchema = z.object({
  title: cleanText(120),
  mode: z.enum(["online", "room"]),
  isTranscriptSaved: z.boolean().default(false),
  glossary: glossarySchema.default([]),
});
export type CreateMeetingInput = z.infer<typeof createMeetingSchema>;

export const updateMeetingSchema = z
  .object({
    glossary: glossarySchema.optional(),
    status: z.literal("ended").optional(),
  })
  .refine((v) => v.glossary !== undefined || v.status !== undefined, {
    message: "Nothing to update",
  });
export type UpdateMeetingInput = z.infer<typeof updateMeetingSchema>;

export const joinCodeSchema = z
  .string()
  .transform(normaliseJoinCode)
  .pipe(z.string().regex(JOIN_CODE_PATTERN, "Invalid join code"));

export const joinRequestSchema = z.object({
  code: joinCodeSchema,
  name: cleanText(60),
  lang: langSchema,
  consent: z.literal(true, { error: "Consent is required to join" }),
});
export type JoinRequest = z.infer<typeof joinRequestSchema>;

export const uuidSchema = z.uuid();

const longText = z.string().max(10_000).nullable();

export const segmentBatchSchema = z.object({
  meetingId: z.uuid(),
  segments: z
    .array(
      z.object({
        id: z.uuid(),
        participantId: z.string().max(64).nullable(),
        sourceLang: langSchema,
        targetLang: langSchema,
        sourceText: longText,
        targetText: longText,
        firstAudioMs: z.number().int().min(0).max(600_000).nullable(),
        engine: z.string().min(1).max(100),
        spokenAt: z.iso.datetime({ offset: true }),
      }),
    )
    .min(1)
    .max(200),
});
export type SegmentBatch = z.infer<typeof segmentBatchSchema>;

export const FLAG_REASONS = ["meaning", "missing", "name", "audio"] as const;

export const flagSchema = z.object({
  segmentId: z.uuid(),
  reason: z.enum(FLAG_REASONS),
  correction: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().max(500))
    .optional()
    .transform((s) => (s ? s : null)),
});
export type FlagInput = z.infer<typeof flagSchema>;

export const loginSchema = z.object({ email: z.email() });
