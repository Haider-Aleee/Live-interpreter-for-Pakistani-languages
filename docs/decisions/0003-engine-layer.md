# 0003: Engine layer: our own engine, one module per model

Date: 2026-12-31. Status: accepted.

## Built-in LiveKit translation vs our engine

`livekit-plugins-google` now has `google.beta.GeminiTranslationModel` (read from
`livekit/agents` main on 2026-12-31). Against our required settings:

| Setting | Built-in | Ours |
| --- | --- | --- |
| Echo (`echo_target_language`) | Yes | Yes |
| Preset voice | **No** `speech_config`: Gemini copies the speaker's voice | Yes, mandatory |
| System instruction (glossary, register) | **No**; its docstring says the session takes no instructions | Yes |
| Input and output transcripts | Yes | Yes |
| Session replacement on `go_away` | Yes, reconnects | Phase 6 |

Without a preset voice the built-in model clones voices, which we have no consent for.
**Decision:** keep our engine behind our interface. Ideas borrowed from the built-in
source: `transcription.finished` also ends a caption line, and a failed send is replayed
on the next connection (we replay the last 2 s).

`livekit-agents` stays at `~=1.5` for now: the worker uses only stable room APIs
(`AgentServer`, `rtc.AudioStream`, `stream_text`, `set_attributes`). Upgrading is a
separate change once there is a real room to test in.

## One module per model (owner's request, 2026-12-31)

- `engines/base.py` holds the contract, `EngineFactory`, and settings helpers.
- Each engine module reads only its own settings in `factory_from_env(env)`.
- `engines/__init__.py` maps `ENGINE` to a module; `config.load_worker_settings()`
  checks the worker's and the engine's variables together and names every missing one.
- The worker (`router.py`, `session.py`, `agent.py`) and `evals/` never import a
  specific engine. A segment's `engine` column comes from `EngineFactory.label`.

How to add a model: `translator/src/engines/README.md`.

## Worker structure

- `session.py`: `TranslationPipe` (engine lifecycle, captions, reconnect with backoff,
  replay of the last 2 s, status) is free of LiveKit and tested with the fake engine;
  `LiveKitTranslationSession` only wires it to tracks and text streams.
- `segments.py` (new, not in the brief's layout): caption segments with UUIDs, ended by
  the engine's signal or 800 ms of quiet.
- Pair status is published as the agent attribute `tx_status:<speaker>:<lang>`
  (`active`, `reconnecting`, `paused` after 3 failed reconnects, `unavailable` after a
  fatal error), for the "translation paused" and "hear original" UI.
- A session nobody listens to closes at once; a muted speaker's sessions close after 10 s.
- Languages are limited to `ur`, `pa`, `en`; the template's "none" option is gone.

Not yet done (later phases): session replacement on `go_away` (6), floor control (4),
saving segments (5), first-audio metrics (6).
