# 0002: Phase 1 language test tool

Date: 2026-12-31. Status: accepted.

## Parts of Phase 2 and 5 brought forward

The eval tool must stream clips through the same engine the worker will use, so Phase 1 adds:

- `translator/src/engines/base.py` (the §5 interface, unchanged), `engines/fake.py`,
  `engines/gemini_live.py`, and `engines/__init__.py` (ENGINE selection, settings that name every
  missing variable).
- `translator/src/glossary.py` (the §5 instruction, term cleaning, 50 x 80 limits).
- `translator/src/pcm.py`: pure PCM helpers (chunking, RMS voice check, tone) with no LiveKit
  import. Not in the brief's layout; it keeps the engines and eval tool free of `livekit.rtc`.

The template's `session.py` is untouched; Phase 2 moves it behind the interface.

## Gemini engine uses google-genai, not raw WebSockets

The template used a raw WebSocket because older google-genai lacked translation settings.
google-genai 3.12 has `TranslationConfig` and sends it, with `speech_config`, inside
`setup.generationConfig` (checked in the installed SDK source). The brief names google-genai, so
the engine uses it, pinned to `>=3.7.0` and `api_version="v1beta"`. `session.receive()` returns
after every completed turn, so the engine calls it in a loop.

## Dependencies

- `google-genai` raised from `>=0.8.0` to `>=3.7.0`.
- `pydantic>=2` and `websockets>=13` declared directly (both were only transitive).
- `av` (PyAV) added to the dev group only: the eval tool decodes phone recordings (m4a, ogg) to
  16 kHz mono without needing ffmpeg installed. It was already installed as a livekit dependency.

## Blind scoring

The brief asks for a comparison of echo on and off. If scorers can see the setting, that can
bias the result, so the score sheet and audio files use random item IDs; `results.csv` maps them
back and `summarise.py` joins them.

## How the delay is measured

`first_audio_ms` in the eval tool runs from the moment the first speech chunk after 500 ms of
silence is sent to the moment the first translated audio arrives at the tool. It excludes LiveKit
and mobile networks, so it is a lower bound on the delay in the app.
