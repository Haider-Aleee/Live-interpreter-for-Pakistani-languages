# Build brief: live meeting interpreter (MVP)

You are the lead engineer on this project. Build the MVP described here, phase by phase, in this repository. The repository is a clone of `livekit-examples/gemini-live-translate` (MIT licence). Extend it; do not rebuild it.

This brief is approved. Do not run a brainstorming or requirements phase again. Ask me only when a decision is missing here and a wrong guess would be costly to undo.

---

## 1. The product

**One line:** Speak Urdu or Punjabi, be heard in English: live interpretation for any meeting, through a link and your own earphones.

A host creates a meeting and shares a link or QR code. Each participant opens it in a phone or laptop browser, chooses one language and wears earphones. Everyone hears everyone else in their own language, with captions.

It works in two modes:

- **Online mode:** participants are in different places.
- **Room mode:** participants sit in the same room, each with a phone and earphones. One person speaks at a time.

People in Pakistan mix English into Urdu and Punjabi all the time. Handling that mixture well is the main reason this product exists.

### In scope

- Urdu (`ur`), Pakistani Punjabi (`pa`) and English (`en`), in every direction
- 2 to 5 participants per meeting
- Translated speech in a neutral preset voice, plus captions
- A glossary for each meeting
- Optional saved transcript, for the host only
- A "that was wrong" button for listeners
- Measured delay for every translated line

### Out of scope: do not build

- Meet, Zoom or Teams bots, or mobile apps
- Voice cloning, emotion controls or gesture features
- Billing, organisations, teams or an admin console
- Recording or storing audio
- Any language not listed above
- Our own speech or translation models

### Success targets

| Measure | Target |
| --- | --- |
| Sentences bilingual listeners judge correct | 85% or more |
| Median delay from start of speech to first translated audio | Under 4 seconds, on mobile data in Pakistan |
| 60-minute meeting | No full sentence lost at an engine session change |

---

## 2. How to work

1. **Read before writing.** Start with `AGENTS.md`, `CLAUDE.md`, `README.md`, `src/` and `translator/`. If the repository differs from this brief, trust the repository and tell me what differs.
2. **Work one phase at a time.** Before each phase, post a short plan. After it, run the checks, commit, report, and stop until I say "continue".
3. **Check APIs against current documentation.** LiveKit and the Gemini Live API change often. Do not write method names, model names or settings from memory.
4. **Test first** for logic: routing, floor control, session replacement, glossary, permissions and request validation. Use the fake engine, so tests need no API key and cost nothing.
5. **Be honest about verification.** Separate what you tested from what you could not. You cannot judge translation quality, or test real phones and real rooms. Give me exact steps to do that, and never report those checks as passed.
6. **Keep changes small.** Add no dependency unless this brief names it or you explain why it is needed. Do not reformat template files you are not changing.
7. **Record decisions.** Add a short note in `docs/decisions/` whenever you depart from this brief.
8. **Never commit secrets, audio clips or transcripts.** Update `.gitignore` before you create any of them.
9. **Ask before** spending money, deploying, deleting data, or changing anything outside this repository.

### Skills

Use these when they are installed. If one is missing, say so once and carry on.

| Skill | Use it for |
| --- | --- |
| LiveKit agent skills, with the LiveKit docs server | Everything in `translator/`, tokens, rooms, worker deployment |
| `gemini-live-api-dev` | The Gemini engine and its connection rules |
| `supabase`, `supabase-postgres-best-practices` | Tables, sign-in, row-level security |
| `vercel-react-best-practices` | Next.js and React code |
| `frontend-design`, `web-design-guidelines` | Designing the screens, then reviewing them |
| `webapp-testing` | Checking the web app in a real browser |
| Superpowers | Test-driven development, debugging, checks before completion. Skip its brainstorming step |

If a skill conflicts with this brief on **what** to build, this brief wins. If it conflicts on **how an API works**, check the official documentation and tell me. In particular, LiveKit's skills are written mainly for conversational voice agents. This worker translates people; it never holds a conversation or answers them.

---

## 3. Architecture

```text
Participant browsers  <-- join token -->  Next.js web app and API  <-->  Supabase
        |      ^                                     ^
  microphone   | translated audio, captions          |  glossary to worker,
        v      |                                     |  finished lines back
   LiveKit Cloud room                                |
        |      ^                                     |
 speaker audio | translated track                    |
        v      |                                     |
   Translator worker (Python) <----------------------+
        |      ^
 16 kHz audio  | 24 kHz audio, source and target text
        v      |
   Gemini 4 Live Translate
```

Rules that must always hold:

- Live audio never passes through the Next.js app.
- The browser never receives the Gemini key, the Supabase service key or the internal API secret.
- The worker has no database credentials. It uses only the internal API.
- There is one engine session per (speaker, target language) pair. Listeners who share a target language share that session.
- No engine session is opened when speaker and listener use the same language.
- Audio is never written to disk or storage.

### Stack

| Layer | Choice |
| --- | --- |
| Web app | Next.js 16, React 19, TypeScript in strict mode (from the template) |
| Styling | Tailwind CSS. If the template uses another approach, tell me before replacing it |
| Live audio | LiveKit Cloud, `livekit-client`, `@livekit/components-react`, `livekit-server-sdk` |
| Worker | Python 3.11+, `livekit-agents`, `google-genai`, Pydantic, `uv` |
| Data and host sign-in | Supabase Postgres and Auth (email link) |
| Validation | Zod |
| Tests | Vitest, Playwright, pytest |
| Errors | Sentry, switched off when no DSN is set |
| Hosting | Vercel for web, LiveKit Cloud Agents for the worker |

Newer `livekit-agents` releases include their own Gemini translation support, while the template was written for an older version. In Phase 2, check whether the built-in support allows our settings: echo, preset voice, system instruction, transcripts and session replacement. Recommend one approach in a decision note. Keep our engine interface either way.

---

## 4. Repository layout

Keep the template's layout. `[T]` exists in the template; `[N]` is new.

```text
CLAUDE.md                          [T] Update with our commands and rules
.env.example                       [T] Extend
docs/decisions/                    [N]
docs/manual-tests.md               [N] Steps for a person to follow
src/
  proxy.ts                         [N] Requires sign-in for /host; guests pass
  app/
    page.tsx                       [T] Landing page, "Create meeting"
    login/page.tsx                 [N] Email-link sign-in
    auth/callback/route.ts         [N] Completes sign-in
    host/page.tsx                  [N] Host's meetings
    host/new/page.tsx              [N] Create a meeting
    host/[id]/page.tsx             [N] Link, QR code, transcript, flags
    session/[code]/page.tsx        [T] Join screen (template uses [id])
    session/[code]/room/
      RoomClient.tsx               [T]
      InCall.tsx                   [T]
      VideoGrid.tsx                [T] Online mode only, optional
      ControlBar.tsx               [T]
      CaptionsSidebar.tsx          [T] Add right-to-left text
      useTranslationRouting.ts     [T] Add room-mode rules
      FloorButton.tsx              [N]
      FlagButton.tsx               [N]
      useFloor.ts                  [N]
      useWakeLock.ts               [N]
    api/
      token/route.ts               [T] Extend
      meetings/route.ts            [N]
      meetings/[id]/route.ts       [N]
      meetings/[id]/export/route.ts   [N]
      flags/route.ts               [N]
      webhooks/livekit/route.ts    [N]
      internal/meetings/[id]/route.ts [N]
      internal/segments/route.ts   [N]
  lib/
    languages.ts                   [T] Reduce to ur, pa, en
    config.ts                      [T]
    schemas.ts                     [N] Zod schemas for every request
    guest-session.ts               [N] Signed guest cookie
    supabase/server.ts             [N]
    supabase/browser.ts            [N]
translator/
  src/
    agent.py                       [T] Entry point
    router.py                      [T] Opens and closes pairs
    session.py                     [T] Use the engine interface; replace sessions
    audio.py                       [T]
    config.py                      [T]
    floor.py                       [N]
    glossary.py                    [N]
    api_client.py                  [N]
    metrics.py                     [N]
    engines/base.py                [N]
    engines/gemini_live.py         [N]
    engines/fake.py                [N]
  tests/                           [T] Extend
evals/
  README.md                        [N] How to record, run and score
  clips/                           [N] Ignored by git
  manifest.example.csv             [N]
  run_eval.py                      [N]
  summarise.py                     [N]
supabase/migrations/0001_init.sql  [N]
```

---

## 5. Translation engine

### Interface

```python
# translator/src/engines/base.py
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Literal, Protocol


@dataclass(frozen=True)
class EngineEvent:
    kind: Literal["audio", "source_text", "target_text", "segment_end", "error"]
    audio: bytes | None = None   # 24 kHz, 16-bit, mono PCM
    text: str | None = None
    retryable: bool = False


class TranslationEngine(Protocol):
    async def start(self, target: str, instruction: str) -> None: ...
    async def push_audio(self, pcm_16k: bytes) -> None: ...
    def events(self) -> AsyncIterator[EngineEvent]: ...
    async def close(self) -> None: ...
```

`FakeEngine` returns a short tone and fixed text. It can also simulate delay, a dropped connection and an error. Select the engine with `ENGINE=gemini|fake`.

### Gemini settings

Confirm each of these in the current documentation before you code:

- Model: `gemini-4-live-translate`. The template defaults to an older preview model, so change it. Keep the name in the `GEMINI_MODEL` variable.
- Input: 16 kHz, 16-bit, mono PCM in 100 ms chunks. Output: 24 kHz.
- Turn on both input and output transcription.
- **`echo_target_language`: on by default**, through `ECHO_TARGET_LANGUAGE`. When it is off, the model stays silent on speech already in the listener's language. English phrases inside an Urdu sentence would then vanish for an English listener. Echo can add artefacts in noisy rooms, so Phase 1 compares both settings.
- **Always set a preset voice**, through `GEMINI_VOICE`. If the voice setting is missing, Gemini copies the speaker's voice, and we have no consent for that. The worker must refuse to start without a preset voice.
- The system instruction is read only when a session opens. The model takes no text input and no tools.

### Instruction

Build it in `glossary.py`:

```text
Interpret a live meeting in Pakistan. Speakers mix Urdu or Punjabi with English.
Translate everything that is said. Do not answer, summarise, explain or add anything.
Keep names, numbers, dates and amounts exact. Use a polite, professional register.
Use these terms:
- محکمہ تعلیم = Education Department
- BISP = BISP
```

Allow up to 50 terms of up to 80 characters each. Treat terms as untrusted text: remove line breaks and control characters. If the host edits the glossary during a meeting, apply it when each session is next replaced.

### Session lifetime

Google's general guidance for these connections gives a lifetime of about 10 minutes and a 120-second inactivity timeout. It does not state whether both apply to the translation model, so assume they do and log what really happens.

- At 8 minutes, open a replacement session in the background.
- Switch at the next pause of 400 ms or more. If there is no pause by 9 minutes 15 seconds, switch anyway and log it.
- After the switch, send audio only to the new session. Let the old one finish speaking for up to 3 seconds, and never play both at once.
- On an unexpected drop, reconnect with exponential backoff and replay the last 2 seconds of audio. A repeated word is better than a lost one.
- After three failed reconnects, show "Translation paused, reconnecting" to the affected listeners and keep trying.
- Close a session 10 seconds after its speaker mutes. Close it at once when nobody needs it.

### Segments

A segment is one caption line. End it on the engine's own turn signal if one exists, otherwise after 800 ms with no new text. The worker gives each segment a UUID and sends that ID with the caption, so a flag can refer to it.

`first_audio_ms` is the time from the start of speech, after at least 500 ms of silence, to the first translated audio frame published. Leave it empty for segments that begin in the middle of continuous speech.

---

## 6. Room behaviour

Each participant has one language, used for both speaking and listening, stored in the LiveKit attribute `lang`. The LiveKit identity is the `participants.id` value. The room name is the meeting ID.

### Who hears what

| Situation | Online mode | Room mode |
| --- | --- | --- |
| Speaker uses my language | Original audio | No audio; they are in the room |
| Speaker uses another language | Translated track only | Translated track only |
| My own voice | Never played | Never played |

- Translated tracks are named `tx:<speaker identity>:<target language>`, as in the template.
- If a translation is unavailable in online mode, offer a "hear original" button. Do not switch without asking.

### Floor control (room mode only)

Several phones in one room pick up the same voice. Without control, one sentence would be translated several times.

- One person holds the floor. The client requests it through a LiveKit remote procedure call to the worker, which grants or refuses.
- The client unmutes only after a grant. The worker also ignores audio from anyone who does not hold the floor, so a faulty client cannot break the rule.
- Release the floor when the speaker taps again, leaves, disconnects, or is silent for 20 seconds.
- Announce the current speaker to everyone through a room or participant attribute.
- The host can take the floor back.

### Browser audio

- Start audio playback from the tap on "Join", because phone browsers block sound until then.
- Microphones start muted.
- Keep the screen awake with the Wake Lock API and request it again when the page becomes visible.
- Use echo cancellation and noise suppression.
- In room mode, ask the person to confirm they are wearing earphones.
- Show clear messages for: microphone refused, meeting ended, meeting full, connection lost, translation paused.

---

## 7. Data and API

### Tables

```sql
create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users(id) on delete cascade,
  join_code text not null unique,
  title text not null check (char_length(title) between 1 and 120),
  mode text not null check (mode in ('online', 'room')),
  status text not null default 'open' check (status in ('open', 'ended')),
  save_transcript boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  last_active_at timestamptz,
  ended_at timestamptz
);

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  lang text not null check (lang in ('ur', 'pa', 'en')),
  is_host boolean not null default false,
  consented_at timestamptz not null,
  joined_at timestamptz not null default now()
);

create table public.glossary_terms (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  source text not null check (char_length(source) between 1 and 80),
  target text not null check (char_length(target) between 1 and 80)
);

create table public.segments (
  id uuid primary key,
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  participant_id uuid references public.participants(id) on delete set null,
  source_lang text not null check (source_lang in ('ur', 'pa', 'en')),
  target_lang text not null check (target_lang in ('ur', 'pa', 'en')),
  source_text text,
  target_text text,
  first_audio_ms integer check (first_audio_ms >= 0),
  engine text not null,
  spoken_at timestamptz not null
);

create table public.flags (
  id uuid primary key default gen_random_uuid(),
  segment_id uuid not null references public.segments(id) on delete cascade,
  participant_id uuid references public.participants(id) on delete set null,
  reason text not null check (reason in ('meaning', 'missing', 'name', 'audio')),
  correction text check (char_length(correction) <= 500),
  created_at timestamptz not null default now(),
  unique (segment_id, participant_id)
);

create index on public.meetings (host_id, created_at desc);
create index on public.participants (meeting_id);
create index on public.glossary_terms (meeting_id);
create index on public.segments (meeting_id, spoken_at);
create index on public.segments (participant_id);
create index on public.flags (participant_id);
```

Turn on row-level security for every table. Add read policies so that a signed-in host sees only their own meetings and the rows that belong to them. Allow no direct access for guests. All writes go through server routes, which check permission first and then use the service key.

When `save_transcript` is false, store segments with `source_text` and `target_text` empty. The server must enforce this, not only the worker.

### Routes

| Route | Caller | Behaviour |
| --- | --- | --- |
| `POST /api/meetings` | Host | Creates a meeting with mode, glossary and transcript setting |
| `GET /api/meetings` | Host | Lists own meetings |
| `GET, PATCH, DELETE /api/meetings/[id]` | Host | Reads, edits glossary, ends or deletes. Ending closes the LiveKit room |
| `POST /api/token` | Guest or host | Takes join code, name, language and consent. Records the participant, sets the guest cookie, returns a LiveKit token and calls the worker into the room |
| `POST /api/flags` | Guest | Needs a valid guest cookie for the same meeting as the segment |
| `GET /api/meetings/[id]/export` | Host | Downloads CSV with source, translation, languages, time and flags |
| `POST /api/webhooks/livekit` | LiveKit | Verifies the signature and updates `last_active_at` |
| `GET /api/internal/meetings/[id]` | Worker | Returns mode, glossary and transcript setting |
| `POST /api/internal/segments` | Worker | Saves a batch; sending the same ID twice is safe |

- Validate every request with Zod and return consistent JSON errors.
- Join codes: 10 or more random characters from a set with no look-alikes, generated with a cryptographic source.
- An empty room must not end the meeting, because people reconnect. A meeting closes when the host ends it or when `expires_at` passes.
- Enforce the five-participant limit on the server as well as in the interface.
- Guest cookie: signed, `HttpOnly`, `Secure`, `SameSite=Lax`, tied to one participant and one meeting.
- LiveKit tokens: one room only, short expiry, no admin rights. Allow a participant to change only their own attributes.
- Compare the internal secret in constant time. Add rate limits to the token, flags and meeting-creation routes.
- A flag can arrive before its segment is saved. Handle this with a short retry in the client.
- Protect the CSV export against spreadsheet formula injection.

### Environment variables

| Variable | Web | Worker |
| --- | --- | --- |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Yes | Yes |
| `INTERNAL_API_SECRET`, `APP_URL`, `SENTRY_DSN` | Yes | Yes |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | No |
| `SUPABASE_SERVICE_ROLE_KEY`, `GUEST_SESSION_SECRET` | Server only | No |
| `NEXT_PUBLIC_ENABLE_PUNJABI` | Yes | No |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_VOICE`, `ECHO_TARGET_LANGUAGE`, `ENGINE` | No | Yes |

Check required variables at startup and name any that are missing. If Supabase now uses different key names, follow its current documentation.

---

## 8. Screens

Design for a phone 360 px wide first, then for a laptop. The interface is in English for the MVP. Aim for calm, high contrast and large touch targets: people will use this while listening to someone else.

1. **Create meeting:** title, mode, glossary rows, "save transcript" switch (off by default).
2. **Share:** large QR code, copy-link button, "start meeting".
3. **Join:** name, language, microphone test, earphone reminder, consent. The consent text says that speech is sent to an AI provider for translation and whether a transcript will be saved.
4. **Meeting:** current speaker, live captions as the main element, one large speak or mute button, language selector, "that was wrong" on each caption.
5. **Host view:** both languages side by side, filter by target language, flagged lines, download, delete.

Rules:

- Urdu and Punjabi text uses `dir="rtl"`, the correct `lang` attribute and a readable Nastaliq font. Give it more line height than English.
- English words inside Urdu lines must keep their correct order. Test lines that mix both.
- Punjabi captions may arrive in Gurmukhi script, which most Pakistani readers cannot read. Detect this. For now, hide Gurmukhi captions and still play the audio. Do not add an automatic script converter without asking me.
- Meet WCAG 2.2 AA: keyboard use, visible focus, labels, and captions announced politely to screen readers.
- Never use colour alone to show who is speaking or muted.

---

## 9. Build phases

Stop after each phase.

### Phase 0: Understand and set up
- Read the repository and current LiveKit and Gemini documentation.
- Report: how the template works, differences from this brief, which skills are available, open questions.
- Update `CLAUDE.md`, `.env.example` and `.gitignore`. Set up linting, type checks and test commands, plus a GitHub Actions workflow that runs them with the fake engine.
- **Done when:** one documented command runs every check and passes.

### Phase 1: Language test tool
- Build `evals/run_eval.py`. It streams clips from a manifest to an engine at real speaking speed. It saves translated audio, both texts and first-audio delay, with echo on and off.
- Write recording and consent guidance. Clips should cover plain Urdu, mixed Urdu-English, Pakistani Punjabi, names and numbers, and background noise.
- Produce a score sheet for bilingual listeners. `summarise.py` reports sentences judged correct, missing English words and median delay, by language and setting.
- **Done when:** it runs end to end with the fake engine, then with one real clip that I provide.
- **My job:** record clips and arrange scoring. You may continue to Phase 2 with Urdu meanwhile. Keep Punjabi switched off until I confirm it reached 85%.

### Phase 2: Engine layer
- Add the interface, the fake engine and the Gemini engine. Move the template's session code behind the interface.
- Reduce languages to Urdu, Punjabi and English.
- **Done when:** tests pass, and I complete a five-minute Urdu-English call using your steps.

### Phase 3: Meetings
- Add the database, host sign-in, create, share and join screens, guest cookie and tokens.
- Test that one host cannot read another host's data and that a guest cannot reach host routes.
- **Done when:** a Playwright test covers create, share and join, and I join from a phone by scanning the code.

### Phase 4: Room mode
- Add floor control and the room audio rules.
- Test two simultaneous requests, a speaker who disconnects while holding the floor, silence timeout and audio from someone without the floor.
- **Done when:** tests pass, and three phones in one room give one translation per sentence with no echo.

### Phase 5: Glossary, transcripts and flags
- Add glossary instructions, saved segments, the host view, export, delete and flags.
- **Done when:** tests prove that no text is stored when transcripts are off, and that deleting a meeting removes everything attached to it.

### Phase 6: Reliability
- Add session replacement, reconnects, failure messages, Sentry and usage metrics.
- Never send speech, transcript text, names or glossary terms to logs or Sentry.
- **Done when:** a simulated 60-minute run with forced drops loses no complete segment, and I complete one real 60-minute call.

### Phase 7: Review and release
- Review security, accessibility and performance. Fix the findings.
- Write `docs/deploy.md` for Supabase, Vercel, LiveKit Cloud Agents and the LiveKit webhook, with separate test and live projects.
- Estimate cost per meeting hour from measured usage.
- **Done when:** the test environment works from a phone in Pakistan on mobile data. Deploy to live only after I approve.

---

## 10. Report format after each phase

Keep it under one page:

1. What now works
2. Checks run, with results
3. What you could not verify, with exact steps for me
4. Departures from this brief, and why
5. Risks or questions
6. The plan for the next phase

---

## 11. Start now

Begin with Phase 0. Read the repository, check the documentation, and post your Phase 0 plan before you change any file.
