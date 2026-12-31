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
