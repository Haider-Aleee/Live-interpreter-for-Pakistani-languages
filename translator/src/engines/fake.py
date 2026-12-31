"""A fake engine for tests and CI: no network, no cost.

For every second of voiced audio it receives, it waits `delay_s` and then
returns fixed source text, a short 24 kHz tone and fixed target text, followed
by a segment end. It can also simulate a dropped connection or a fatal error.
"""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import AsyncIterator, Mapping

from engines.base import (
    INPUT_SAMPLE_RATE,
    OUTPUT_SAMPLE_RATE,
    EngineEvent,
    EngineFactory,
)
from pcm import chunk_size, is_voiced, tone


class FakeEngine:
    def __init__(
        self,
        *,
        delay_s: float = 0.3,
        speech_per_segment_ms: int = 1000,
        tone_ms: int = 300,
        source_text: str = "[fake source]",
        target_text: str = "[fake translation]",
        drop_after_chunks: int | None = None,
        error_after_chunks: int | None = None,
    ) -> None:
        self._delay_s = delay_s
        self._segment_bytes = chunk_size(INPUT_SAMPLE_RATE, speech_per_segment_ms)
        self._tone = tone(OUTPUT_SAMPLE_RATE, tone_ms)
        self._source_text = source_text
        self._target_text = target_text
        self._drop_after = drop_after_chunks
        self._error_after = error_after_chunks

        self.target: str | None = None
        self.instruction: str | None = None
        self._queue: asyncio.Queue[EngineEvent | None] = asyncio.Queue()
        self._started = False
        self._ended = False
        self._chunks = 0
        self._voiced_bytes = 0
        self._tasks: set[asyncio.Task] = set()
        self.closed = False

    @property
    def chunks_received(self) -> int:
        return self._chunks

    async def start(self, target: str, instruction: str) -> None:
        self.target = target
        self.instruction = instruction
        self._started = True

    async def push_audio(self, pcm_16k: bytes) -> None:
        if not self._started:
            raise RuntimeError("push_audio before start")
        if self._ended:
            if self._drop_after is not None:
                raise ConnectionError("fake engine connection dropped")
            return
        if self._drop_after is not None and self._chunks >= self._drop_after:
            self._end(EngineEvent("error", text="simulated drop", retryable=True))
            raise ConnectionError("fake engine connection dropped")

        self._chunks += 1
        if self._error_after is not None and self._chunks >= self._error_after:
            self._end(EngineEvent("error", text="simulated error", retryable=False))
            return

        if is_voiced(pcm_16k):
            self._voiced_bytes += len(pcm_16k)
            if self._voiced_bytes >= self._segment_bytes:
                self._voiced_bytes = 0
                task = asyncio.create_task(self._emit_segment())
                self._tasks.add(task)
                task.add_done_callback(self._tasks.discard)

    async def _emit_segment(self) -> None:
        await asyncio.sleep(self._delay_s)
        if self._ended:
            return
        for ev in (
            EngineEvent("source_text", text=self._source_text),
            EngineEvent("audio", audio=self._tone),
            EngineEvent("target_text", text=self._target_text),
            EngineEvent("segment_end"),
        ):
            self._queue.put_nowait(ev)

    def _end(self, last: EngineEvent | None = None) -> None:
        if self._ended:
            return
        self._ended = True
        if last is not None:
            self._queue.put_nowait(last)
        self._queue.put_nowait(None)

    async def events(self) -> AsyncIterator[EngineEvent]:
        while (ev := await self._queue.get()) is not None:
            yield ev

    async def close(self) -> None:
        self.closed = True
        for task in list(self._tasks):
            task.cancel()
        for task in list(self._tasks):
            with contextlib.suppress(asyncio.CancelledError):
                await task
        self._end()


def factory_from_env(env: Mapping[str, str]) -> EngineFactory:
    """The fake engine needs no settings. FAKE_ENGINE_DELAY_S tunes its delay."""
    delay = float(env.get("FAKE_ENGINE_DELAY_S", "") or 0.3)
    return EngineFactory(label="fake", build=lambda _echo: FakeEngine(delay_s=delay))
