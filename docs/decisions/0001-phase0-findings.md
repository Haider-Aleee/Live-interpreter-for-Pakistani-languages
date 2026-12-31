# 0001: Phase 0 findings and departures from the brief

Date: 2026-12-31. Status: accepted (owner said "continue with what you think is best").

## 1. Engine session replacement follows Gemini's documented lifetime

**Brief:** assume a ~10-minute connection lifetime; open a replacement at 8 min, switch at the next
400 ms pause, force the switch by 9 min 15 s.

**Docs (Gemini Live Translate guide, read 2026-12-31):** `gemini-4-live-translate` supports up to
60 minutes of continuous streaming. The server refreshes the connection internally, so manual
session resumption is not required. A `goAway` message (`timeLeft`) arrives about 50 seconds
before a disconnect. The 120-second client inactivity timeout still applies (close code 1008).

**Decision:** replace a session when `goAway` arrives, before the 60-minute limit, and when the
glossary changes. Keep the same switch rules (next pause of 400 ms or more, old session finishes
speaking for up to 3 s, never both at once). Keep the brief's 8-minute replacement in code behind
a setting, off by default, in case real sessions end earlier than documented. Log every real
session end and its cause so we can check. Send silence during long pauses, or close the session,
to avoid the inactivity timeout.

## 2. Styling stays as the template's plain CSS

The template has no Tailwind; it uses CSS variables and classes in `src/app/globals.css`. Adding
Tailwind would mean two styling systems and a new dependency. New screens use the existing CSS.

## 3. Supabase key names

Supabase now issues publishable (`sb_publishable_...`) and secret (`sb_secret_...`) keys; `anon`
and `service_role` are legacy. Following the brief's "follow current documentation" rule:

| Brief | Used |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| `SUPABASE_SERVICE_ROLE_KEY` | `SUPABASE_SECRET_KEY` |

Re-check against Supabase's Next.js docs when Phase 3 adds the client code.

## 4. Python floor is 3.11; local and CI use 3.12

`pyproject.toml` allowed 3.10; the brief says 3.11+. Raised to `>=3.11, <3.15`.
`translator/.python-version` pins 3.12 so uv does not pick up an unsupported system Python
(this machine has 3.15). The lockfile change only drops 3.10 backport packages.

## 5. Other template findings, handled in later phases

- The template sets no Gemini voice, so Gemini copies each speaker's voice (consent problem),
  and hard-codes `echoTargetLanguage: false`. Fixed in Phase 2.
- `livekit-agents` is pinned `~=1.5` (latest is 1.9.7). It now ships
  `google.beta.GeminiTranslationModel`; its signature shows echo and transcription options but no
  voice or system instruction, and defaults to the 3.5 preview model. Phase 2 decides between it
  and our own engine.
- `websockets` is used directly but only installed transitively. Declared in Phase 2.
- The template's two workflows sat in `translator/.github/`, where GitHub never runs them. They
  were replaced by `.github/workflows/ci.yml`.
- Three template React files failed the current `react-hooks/set-state-in-effect` lint rule.
  `SelfView.tsx` was fixed. The other two (`session/[id]/page.tsx`, `RoomClient.tsx`) read
  sessionStorage and are replaced in Phase 3, so they have a line-level suppression until then.
