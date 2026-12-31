# Translation engines

Every model sits behind one contract, `TranslationEngine` in `base.py`. The worker
(`router.py`, `session.py`) and the eval tool only ever see that contract and an
`EngineFactory`. **To change model, you replace or add one module here; nothing else
in the codebase changes.**

## The contract

| Method | Meaning |
| --- | --- |
| `start(target, instruction)` | Open a session translating into `target` (`ur`, `pa`, `en`). `instruction` is the system instruction, read only here. |
| `push_audio(pcm_16k)` | 100 ms of 16 kHz, 16-bit, mono PCM. |
| `events()` | Async iterator of `EngineEvent`s until the session ends. |
| `close()` | End the session. Safe to call twice. |

Events: `audio` (24 kHz, 16-bit, mono PCM), `source_text` (what was said),
`target_text` (the translation), `segment_end` (the engine's own end-of-line signal,
if it has one), `error` (`retryable=True` means a fresh engine may succeed; after an
error the stream ends).

If a model uses other sample rates or formats, convert **inside its module**. If a
model has no end-of-line signal, never emit `segment_end`: the worker ends lines
after 800 ms without new text.

## Adding or swapping a model

1. Create `engines/<name>.py` with:
   - a class implementing the four methods above;
   - `factory_from_env(env) -> EngineFactory`, which reads **its own** settings from
     `env` (use `require(env, ...)` so missing variables are named at startup) and
     returns `EngineFactory(label="<name>:<model id>", build=...)`.
   `build(echo)` receives the echo preference (`None` = the engine's default);
   ignore it if the model has no such option.
2. Add one line to `REGISTRY` in `engines/__init__.py`.
3. Add the module's variables to `translator/.env.example`.
4. Set `ENGINE=<name>`.
5. Add a test like `tests/test_gemini_engine.py` (setup config and message mapping,
   no network), and run the language test in `evals/` before switching meetings to it.

The existing test `test_every_registered_engine_module_provides_a_factory` checks that
every registered module follows step 1.

## Engines

| `ENGINE` | Module | Notes |
| --- | --- | --- |
| `gemini` | `gemini_live.py` | Gemini Live Translate. Needs `GEMINI_API_KEY` and `GEMINI_VOICE` (a preset voice; without one Gemini copies the speaker's voice, so the worker refuses to start). Optional `GEMINI_MODEL`, `ECHO_TARGET_LANGUAGE`. |
| `fake` | `fake.py` | Tests and CI. Returns a tone and fixed text per second of speech; simulates delay, drops and errors. Optional `FAKE_ENGINE_DELAY_S`. |
