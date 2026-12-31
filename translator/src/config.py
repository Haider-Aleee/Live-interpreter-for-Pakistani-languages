"""Constants for the translator worker. Engine and model settings live in
`engines/` (ENGINE selects one); nothing here names a model."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

from engines import load_engine_factory
from engines.base import (
    INPUT_CHUNK_MS,
    INPUT_SAMPLE_RATE,
    OUTPUT_SAMPLE_RATE,
    EngineFactory,
    MissingSettingsError,
)

# --- Languages -------------------------------------------------------------

# Every participant has one language, used for speaking and listening.
LANGUAGES = ("ur", "pa", "en")

# Participant attribute carrying each participant's language.
PARTICIPANT_LANG_ATTR = "lang"

# --- Audio (engine contract) -------------------------------------------------

ENGINE_INPUT_SAMPLE_RATE = INPUT_SAMPLE_RATE
ENGINE_OUTPUT_SAMPLE_RATE = OUTPUT_SAMPLE_RATE
ENGINE_CHUNK_MS = INPUT_CHUNK_MS
AUDIO_CHANNELS = 1

# --- LiveKit naming ------------------------------------------------------------

CAPTION_TOPIC = "lk.translation"


def translation_track_name(speaker_identity: str, target_lang: str) -> str:
    """Translated tracks are named tx:<speaker identity>:<target language>."""
    return f"tx:{speaker_identity}:{target_lang}"


def agent_status_attr(speaker_identity: str, target_lang: str) -> str:
    """Agent attribute carrying one pair's status: active, reconnecting,
    paused or unavailable. Empty when the pair is closed."""
    return f"tx_status:{speaker_identity}:{target_lang}"


# --- Router behaviour -----------------------------------------------------------

# Debounce window for room state changes before reconciling sessions.
RECONCILE_DEBOUNCE_SEC = 0.25

# Close a session this long after its speaker mutes (BUILD_PROMPT §5).
SESSION_GRACE_SEC = 10.0

# --- Reconnects -------------------------------------------------------------------

RECONNECT_BACKOFF_SEC = [0.5, 1.0, 2.0, 4.0, 8.0, 16.0, 30.0]
# Audio replayed into a replacement engine after a drop.
REPLAY_AUDIO_SEC = 2.0


# --- Startup settings ----------------------------------------------------------

WORKER_REQUIRED_ENV = (
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
    "INTERNAL_API_SECRET",
    "APP_URL",
)


@dataclass(frozen=True)
class WorkerSettings:
    app_url: str
    internal_api_secret: str
    engine_factory: EngineFactory


def load_worker_settings(env: Mapping[str, str] | None = None) -> WorkerSettings:
    """Check every required variable at startup; raise one error naming all
    missing ones, including those the selected engine needs."""
    env = os.environ if env is None else env
    missing = [name for name in WORKER_REQUIRED_ENV if not env.get(name, "").strip()]
    factory: EngineFactory | None = None
    try:
        factory = load_engine_factory(env)
    except MissingSettingsError as exc:
        missing += exc.missing
    if missing:
        raise MissingSettingsError(missing)
    assert factory is not None
    return WorkerSettings(
        app_url=env["APP_URL"].strip(),
        internal_api_secret=env["INTERNAL_API_SECRET"].strip(),
        engine_factory=factory,
    )
