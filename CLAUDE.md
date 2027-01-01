@AGENTS.md

# Live meeting interpreter

Speak Urdu or Punjabi, be heard in English. Built on `livekit-examples/gemini-live-translate`.
The approved brief is `BUILD_PROMPT.md`; departures from it are recorded in `docs/decisions/`.

## Commands

| What | Command |
| --- | --- |
| Every check (lint, types, unit tests, worker tests, browser tests) | `pnpm check` |
| Web checks only | `pnpm check:web` (`lint`, `typecheck`, `test`) |
| Browser tests only | `pnpm test:e2e` (Playwright; first run `pnpm exec playwright install chromium`) |
| Worker checks only | `pnpm check:worker` (ruff check, ruff format check, pytest) |
| Install everything | `pnpm install` then `cd translator && uv sync` |
| Run web + worker locally | `pnpm dev` (`BACKEND=local` trial: `docs/local-trial.md`) |
| Language test (see `evals/README.md`) | `cd translator && uv run python ../evals/run_eval.py --manifest ../evals/clips/manifest.csv` |

Python runs only inside `translator/.venv` (uv-managed); the eval tool uses the same environment.
Requirements: Node 22+, pnpm (version pinned in `package.json`), uv. The worker uses
Python 3.12 from `translator/.python-version`; uv downloads it if needed.

Worker tests always run with `ENGINE=fake` and no Gemini key (`translator/tests/conftest.py`),
so they need no credentials and cost nothing. CI (`.github/workflows/ci.yml`) runs the same checks.

## Swapping providers and models

- Translation model: one module in `translator/src/engines/` plus one registry line;
  see `translator/src/engines/README.md`.
- Database, host sign-in, LiveKit: one module each behind the contracts in `src/lib/`;
  `src/lib/backend.ts` is the only file that names them. `BACKEND=memory` is the test set,
  `BACKEND=local` the one-machine trial (real LiveKit, in-memory data); both refused in production.

## Rules that must always hold

- Live audio never passes through the Next.js app.
- The browser never receives the Gemini key, the Supabase secret key or `INTERNAL_API_SECRET`.
- The worker has no database credentials; it uses only `/api/internal/*`.
- One engine session per (speaker, target language) pair; listeners sharing a language share it.
- No engine session when speaker and listener use the same language.
- Audio is never written to disk or storage.
- The Gemini engine always sets a preset voice (`GEMINI_VOICE`); without one Gemini copies the
  speaker's voice. The worker refuses to start without it.
- Never send speech, transcript text, names or glossary terms to logs or Sentry.

## Working rules

- Check LiveKit and Gemini APIs against current docs (LiveKit docs MCP / `lk docs`,
  `gemini-live-api-dev` skill) before writing them. Read `node_modules/next/dist/docs/` for Next.js.
- Test first for logic, using the fake engine.
- Never commit secrets, audio clips or transcripts. `.gitignore` covers `.env*`, `evals/clips/`,
  `evals/out/` and audio files; extend it before creating any new kind of such file.
- Add no dependency unless the brief names it or the reason is written down.
- Styling is the template's plain CSS in `src/app/globals.css` (no Tailwind); see decision 0001.
