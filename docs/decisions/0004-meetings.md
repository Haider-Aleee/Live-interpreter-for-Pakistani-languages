# 0004: Meetings, sign-in, join flow

Date: 2026-12-31. Status: accepted.

## Providers behind interfaces (owner's request: swap one module, not the codebase)

`src/lib/backend.ts` is the only file that names providers:

| Contract | File | Real | Test |
| --- | --- | --- | --- |
| `MeetingStore` (data) | `src/lib/data/types.ts` | `SupabaseStore` | `MemoryStore` |
| `HostAuth` (host sign-in) | `src/lib/auth.ts` | `SupabaseHostAuth` (email link, `getClaims`) | `FakeHostAuth` (cookie) |
| `LiveKitGateway` (tokens, rooms, webhooks) | `src/lib/livekit.ts` | `LiveKitCloudGateway` | `FakeLiveKitGateway` |

`BACKEND=memory` selects the test set. It exists so the route tests and the Playwright test
run with no accounts or keys, and it is refused when `NODE_ENV=production`. Route handlers
and pages call `getBackend()` and the rules in `src/lib/meetings.ts`; none import a provider.

## Departures from the brief

- **`save_transcript` is named `is_transcript_saved`.** The organisation's data-standards
  hook (D14) requires booleans to start with `is_`/`has_`/`can_`. The API field to the worker
  stays `saveTranscript`.
- **Hard delete; D9 (soft delete) kept as a warning.** The hook asks for `deleted_at` on every
  table. The brief requires that deleting a meeting removes everything attached to it, and
  that no transcript text survives; soft delete would keep names and transcripts. Owner chose
  hard delete on 2026-12-31; `.data-standards.json` lists `D9-no-deleted-at` as warn-only.
- **`glossary_terms.position`** added so terms keep the host's order.
- **Explicit grants** in the migration: Supabase stopped exposing new public tables to the
  Data API by default (enforced 2026-10-30). Hosts get `select` (filtered by RLS); the server's
  secret key gets read/write; `anon` gets nothing.
- **Supabase key names**: publishable/secret keys (decision 0001).
- **Join flow renders the meeting on the join page** instead of a separate `/room` route, so
  audio playback can start from the tap on "Join" (phone browsers block sound otherwise).
  The room components stay in `session/[code]/room/` as the brief's layout shows.
- **Dispatch name** changed from `gemini-translator` to `meeting-interpreter`: it no longer
  names a model.
- **`src/lib/backend.ts`, `auth.ts`, `livekit.ts`, `meetings.ts`, `route.ts`, `http.ts`,
  `secrets.ts`, `rate-limit.ts`, `safe-next.ts`, `host-page.ts`, `data/*`** are new files not in
  the brief's layout; each holds one concern above.
- **New dependencies**: `qrcode` (the share screen's QR code; renders SVG on the server, no
  network) and `@electric-sql/pglite` (dev only: real Postgres in-process, so row-level
  security is tested without Docker, which this machine does not have).

## Security notes

- Host routes return 401 to guests and 404 for another host's meeting (no existence leak).
- The secret key bypasses RLS, so every host query in `SupabaseStore` also filters by `host_id`.
- Guest cookie: HMAC-SHA256, HttpOnly, Secure, SameSite=Lax, 24 h, one participant and meeting.
- LiveKit tokens: one room, 10-minute TTL, no admin grant, `canUpdateOwnMetadata` only (own
  attributes); the language attribute is set by the server in the token.
- The five-person limit is checked against LiveKit's live participant list (agents excluded)
  and by the room's `maxParticipants` (5 + translator). A participant rejoining from the same
  browser keeps their identity and is not counted twice.
- Internal API: bearer secret compared in constant time.
- Rate limits are in memory, per server instance. On Vercel that limits bursts per instance,
  not globally; a shared store (e.g. Upstash Redis) would be needed for a global limit. Noted
  for Phase 7.
- Sign-in redirects accept only same-site relative paths.
