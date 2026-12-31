# Manual tests

Checks a person must do: translation quality, real phones and real rooms. Automated checks
cannot cover these, so they are never reported as passed until someone has done them.
Each phase adds its steps here.

## Phase 0: setup

1. Clone the repo on a clean machine with Node 22+, pnpm and uv installed.
2. Run `pnpm install`, then `cd translator && uv sync && cd ..`.
3. Run `pnpm check`. Expected: every step passes, and no `.env.local` or API key is needed.
4. Push a branch and open a pull request. Expected: the CI workflow's `web` and `worker` jobs pass.
