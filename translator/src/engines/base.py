"""The translation engine contract (BUILD_PROMPT §5).

Everything outside `engines/` depends only on this file. To use a different model,
add one module to `engines/` that implements `TranslationEngine` and exposes
`factory_from_env(env) -> EngineFactory`, register it in `engines/__init__.py`,
and set ENGINE=<name>. See engines/README.md.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable, Mapping
from dataclasses import dataclass
from typing import Literal, Protocol

INPUT_SAMPLE_RATE = 16000  # engines take 16 kHz, 16-bit, mono PCM
OUTPUT_SAMPLE_RATE = 24000  # and return 24 kHz, 16-bit, mono PCM
INPUT_CHUNK_MS = 100  # callers push 100 ms chunks


@dataclass(frozen=True)
class EngineEvent:
    kind: Literal["audio", "source_text", "target_text", "segment_end", "error"]
    audio: bytes | None = None  # 24 kHz, 16-bit, mono PCM
    text: str | None = None
    retryable: bool = False


class TranslationEngine(Protocol):
    """One live translation session: one speaker's audio into one target language.

    - `start` opens the session; `instruction` is read only here.
    - `push_audio` takes 100 ms of 16 kHz mono PCM.
    - `events` yields output until the session ends (after `close`, or after an
      `error` event). `retryable=True` means a fresh engine may succeed.
    - `close` is idempotent.

    An engine whose model uses other sample rates converts inside its module.
    """

    async def start(self, target: str, instruction: str) -> None: ...
    async def push_audio(self, pcm_16k: bytes) -> None: ...
    def events(self) -> AsyncIterator[EngineEvent]: ...
    async def close(self) -> None: ...


class MissingSettingsError(RuntimeError):
    def __init__(self, missing: list[str]) -> None:
        self.missing = missing
        super().__init__("missing required settings: " + ", ".join(missing))


@dataclass(frozen=True)
class EngineFactory:
    """Builds fresh engines. `label` is stored with each segment (e.g.
    "gemini:gemini-4-live-translate") so results can be traced to a model.

    `echo_target_language`: whether speech already in the target language is
    repeated. None means the engine's configured default. Engines that cannot
    honour it ignore it.
    """

    label: str
    build: Callable[[bool | None], TranslationEngine]

    def __call__(
        self, *, echo_target_language: bool | None = None
    ) -> TranslationEngine:
        return self.build(echo_target_language)


def parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def require(env: Mapping[str, str], *names: str) -> dict[str, str]:
    """Return the named settings, or raise one error naming every missing one."""
    values = {name: env.get(name, "").strip() for name in names}
    missing = [name for name, value in values.items() if not value]
    if missing:
        raise MissingSettingsError(missing)
    return values
