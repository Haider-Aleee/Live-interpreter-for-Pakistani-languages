# 0005: Transcripts, flags, local trial mode

Date: 2027-01-01. Status: accepted. Phase 4 (room mode) was skipped at the owner's request;
floor control and room-mode audio rules are not built yet.

## Transcripts

- The worker sends each finished caption line to `POST /api/internal/segments` in batches
  (every 2 s or 50 lines), retrying failures and keeping at most 2,000 lines in memory.
- When a meeting does not save transcripts, the worker sends `null` text **and** the server
  replaces any text with `null` before storing (`src/lib/transcripts.ts`). Tested, including a
  mutation check that removes the server rule.
- Segment ids are UUIDs from the worker; the server ignores ids it already has, so resending
  is safe. A speaker id that is not a participant of the meeting is stored as `null`.
- `first_audio_ms` is stored when provided; the worker does not measure it yet (Phase 6).

## Flags

- One flag per person per line; flagging again replaces the reason.
- A line can be flagged before the worker has saved it: the server answers 404 and the
  client retries up to three times, 1.5 s apart.
- **Departure:** when transcripts are off, the optional correction text is dropped, because
  it describes what was said. The reason is still stored.

## Glossary

The worker reads the glossary when each translation session opens (cached 20 s), so a host's
edit reaches sessions as they are replaced, as the brief asks. Until Phase 6 adds scheduled
replacement, a running session keeps its glossary until it closes (e.g. 10 s after the
speaker mutes).

## CSV export

Formula injection: any cell starting with `=`, `+`, `-`, `@`, tab or carriage return gets a
leading `'`. The file starts with a UTF-8 byte-order mark so spreadsheet apps show Urdu.

## Local trial mode (new)

`BACKEND=local`: real LiveKit (so translation works) with in-memory meetings and a
"Continue as test host" button instead of email sign-in. For trying the app on one machine
without Supabase; refused in production; data is lost on restart. See `docs/local-trial.md`.
