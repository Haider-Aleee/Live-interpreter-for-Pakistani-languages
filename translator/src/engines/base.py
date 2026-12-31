"""The translation engine interface (BUILD_PROMPT §5). The worker and the eval
tool depend only on this, so engines can be swapped with ENGINE=gemini|fake."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Literal, Protocol

INPUT_SAMPLE_RATE = 16000  # engines take 16 kHz, 16-bit, mono PCM
OUTPUT_SAMPLE_RATE = 24000  # and return 24 kHz, 16-bit, mono PCM
INPUT_CHUNK_MS = 100


@dataclass(frozen=True)
class EngineEvent:
    kind: Literal["audio", "source_text", "target_text", "segment_end", "error"]
    audio: bytes | None = None  # 24 kHz, 16-bit, mono PCM
    text: str | None = None
    retryable: bool = False


class TranslationEngine(Protocol):
    async def start(self, target: str, instruction: str) -> None: ...
    async def push_audio(self, pcm_16k: bytes) -> None: ...
    def events(self) -> AsyncIterator[EngineEvent]: ...
    async def close(self) -> None: ...
