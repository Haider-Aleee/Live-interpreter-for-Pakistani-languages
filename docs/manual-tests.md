# Manual tests

Checks a person must do: translation quality, real phones and real rooms. Automated checks
cannot cover these, so they are never reported as passed until someone has done them.
Each phase adds its steps here.

## Phase 0: setup

1. Clone the repo on a clean machine with Node 22+, pnpm and uv installed.
2. Run `pnpm install`, then `cd translator && uv sync && cd ..`.
3. Run `pnpm check`. Expected: every step passes, and no `.env.local` or API key is needed.
4. Push a branch and open a pull request. Expected: the CI workflow's `web` and `worker` jobs pass.

## Phase 1: language test

1. Record clips with written consent, following `evals/README.md` sections 1 and 2.
   Put them and a `manifest.csv` in `evals/clips/`.
2. Free trial run: `cd translator`, set `ENGINE=fake`, run
   `uv run python ../evals/run_eval.py --manifest ../evals/clips/manifest.csv`.
   Expected: a new folder in `evals/out/` with `results.csv`, `score_sheet.csv` and `audio/`.
3. Real run with one clip: set `ENGINE=gemini`, `GEMINI_API_KEY` and `GEMINI_VOICE` in
   `translator/.env.local`, then add `--limit 1`. Confirm the cost prompt.
   Expected: `results.csv` has source and target text and a `first_audio_ms`; the audio files
   play in a preset voice (not the speaker's own voice) in the target language.
4. Listen to both items for that clip (echo on and off). Note whether English words inside an
   Urdu sentence survive in each.
5. Give the score sheet to bilingual scorers (section 5), then run `summarise.py` (section 6).

## Before Phases 2 and 3: one-time setup (test project)

1. **Supabase** (a test project): run `supabase/migrations/0001_init.sql` in the SQL editor.
   In Authentication > URL configuration, set the Site URL to your app URL and add
   `http://localhost:3000/auth/callback` (and the deployed URL's `/auth/callback`) to the
   redirect URLs. Copy the project URL, publishable key and secret key into `.env.local`.
2. **LiveKit Cloud** (a test project): copy the URL, API key and secret into both `.env.local`
   and `translator/.env.local`. Optional for now: add a webhook to
   `<app URL>/api/webhooks/livekit`.
3. Generate two long random strings for `GUEST_SESSION_SECRET` and `INTERNAL_API_SECRET`
   (same `INTERNAL_API_SECRET` in both env files), e.g.
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
4. In `translator/.env.local` set `ENGINE=gemini`, `GEMINI_API_KEY`, `GEMINI_VOICE=Kore`,
   `APP_URL=http://localhost:3000`.
5. Run `pnpm dev` (web and worker together). The worker refuses to start and names every
   missing variable if anything is unset.

## Phase 2: five-minute Urdu-English call

1. Create an online meeting, open its link on two devices (laptop + phone, or two browsers),
   with earphones on both.
2. Join one as Urdu, one as English. Unmute both.
3. Speak for five minutes in turns, mixing English words into Urdu.
   Expected: each person hears the other in their own language, in a preset voice (not the
   speaker's own voice), with captions in their language; Urdu captions are right-to-left.
4. Note anything wrong: missing words, English words dropped from Urdu sentences, delays.

## Phase 3: meetings

1. Open `/host`: you are sent to sign in. Enter your email, open the link from the email.
   Expected: you land on "Your meetings".
2. Create a meeting with a glossary term and "Save transcript" on. Expected: the share page
   shows a large QR code, the link and the code.
3. Scan the QR code with a phone on mobile data. Expected: the join page shows the title and
   says a transcript is saved. Join with earphones confirmed (room mode).
4. In a private window (no sign-in), open `/host`. Expected: sent to sign-in.
5. Sign in as a second email and open the first host's `/host/<id>` URL. Expected: "not found".
6. End the meeting from the share page. Expected: people in it see "Meeting ended"; the link
   now shows "Meeting ended".
7. Try to join a sixth person. Expected: "This meeting is full (5 people)."

## Phase 5: glossary, transcripts and flags

Follow `docs/local-trial.md` steps 1 to 9 (local trial), or the same steps against the
Supabase test project. Expected results are listed under each step there. In addition, with
Supabase: delete a meeting from the share page, then check in the Supabase table editor that
its rows are gone from `participants`, `segments` and `flags`.
