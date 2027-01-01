"""One translation session: one speaker's microphone into one target language.

`TranslationPipe` holds the logic and knows nothing about LiveKit: it reads
100 ms PCM chunks, drives a `TranslationEngine` from the configured factory,
splits text into caption segments, and reconnects when the engine drops.

`LiveKitTranslationSession` is the thin LiveKit wrapper: it feeds the speaker's
track into the pipe, publishes translated audio on `tx:<speaker>:<target>`, and
sends captions on the `lk.translation` text stream.

Nothing here names a model: swapping models never touches this file.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import random
import time
from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from datetime import UTC, datetime
from typing import Literal

from livekit import rtc

from audio import iter_pcm_chunks, make_audio_source, push_pcm_to_source
from config import (
    CAPTION_TOPIC,
    RECONNECT_BACKOFF_SEC,
    REPLAY_AUDIO_SEC,
    agent_status_attr,
    translation_track_name,
)
from engines.base import INPUT_CHUNK_MS, EngineFactory, TranslationEngine
from segments import CaptionUpdate, Segmenter
from transcript import SegmentRecord

logger = logging.getLogger("translator.session")

Status = Literal["active", "reconnecting", "paused", "unavailable"]
# After this many failed reconnects in a row, listeners see "Translation paused".
PAUSE_AFTER_FAILURES = 3

Outcome = Literal["closed", "retry", "fatal"]


class TranslationPipe:
    def __init__(
        self,
        *,
        factory: EngineFactory,
        target: str,
        instruction: str,
        audio_in: AsyncIterator[bytes],
        on_audio: Callable[[bytes], Awaitable[None]],
        on_caption: Callable[[CaptionUpdate], Awaitable[None]],
        on_status: Callable[[Status], Awaitable[None]] | None = None,
        backoff_s: Sequence[float] = RECONNECT_BACKOFF_SEC,
        replay_s: float = REPLAY_AUDIO_SEC,
        drain_s: float = 3.0,
    ) -> None:
        self._factory = factory
        self._target = target
        self._instruction = instruction
        self._audio_in = audio_in
        self._on_audio = on_audio
        self._on_caption = on_caption
        self._on_status = on_status
        self._backoff_s = list(backoff_s) or [0.0]
        self._drain_s = drain_s

        self._recent: deque[bytes] = deque(
            maxlen=max(1, int(replay_s * 1000 / INPUT_CHUNK_MS))
        )
        self._segmenter = Segmenter()
        self._engine: TranslationEngine | None = None
        self._engine_failed = False
        self._push_lock = asyncio.Lock()
        self._closed = asyncio.Event()
        self._input_done = asyncio.Event()
        self._failures = 0
        self._status: Status | None = None

    # --- public ---------------------------------------------------------

    async def run(self) -> None:
        reader = asyncio.create_task(self._read_audio(), name="pipe-reader")
        ticker = asyncio.create_task(self._tick(), name="pipe-ticker")
        try:
            while not self._closed.is_set():
                outcome = await self._run_engine_once()
                await self._emit_captions(self._segmenter.flush())
                if outcome == "closed" or self._input_done.is_set():
                    break
                if outcome == "fatal":
                    await self._set_status("unavailable")
                    break
                self._failures += 1
                await self._set_status(
                    "paused"
                    if self._failures >= PAUSE_AFTER_FAILURES
                    else "reconnecting"
                )
                delay = self._backoff_s[
                    min(self._failures - 1, len(self._backoff_s) - 1)
                ]
                delay += random.uniform(0, delay * 0.2)
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self._closed.wait(), timeout=delay)
        finally:
            self._closed.set()
            for task in (reader, ticker):
                task.cancel()
            for task in (reader, ticker):
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task
            await self._close_engine()

    async def close(self) -> None:
        self._closed.set()
        await self._close_engine()

    # --- engine lifecycle -------------------------------------------------

    async def _run_engine_once(self) -> Outcome:
        engine = self._factory()
        self._engine_failed = False
        try:
            await engine.start(self._target, self._instruction)
        except Exception as exc:
            logger.warning("engine start failed: %s", type(exc).__name__)
            await _safe_close(engine)
            return "retry"

        # Replay recent audio first: a repeated word is better than a lost one.
        async with self._push_lock:
            try:
                for chunk in list(self._recent):
                    await engine.push_audio(chunk)
                if self._recent:
                    await self._push_ok()
            except Exception as exc:
                logger.warning("engine replay failed: %s", type(exc).__name__)
                await _safe_close(engine)
                return "retry"
            self._engine = engine

        watcher = asyncio.create_task(self._close_when_done(engine))
        outcome: Outcome = "closed"
        try:
            async for ev in engine.events():
                if ev.kind == "audio" and ev.audio:
                    await self._on_audio(ev.audio)
                elif ev.kind in ("source_text", "target_text") and ev.text:
                    kind = "source" if ev.kind == "source_text" else "target"
                    await self._emit_captions(
                        self._segmenter.text(kind, ev.text, time.monotonic())
                    )
                elif ev.kind == "segment_end":
                    await self._emit_captions(self._segmenter.end(time.monotonic()))
                elif ev.kind == "error":
                    logger.warning("engine error (retryable=%s)", ev.retryable)
                    outcome = "retry" if ev.retryable else "fatal"
        finally:
            watcher.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await watcher
            if self._engine is engine:
                self._engine = None
            await _safe_close(engine)
        if outcome == "closed" and self._engine_failed and not self._closed.is_set():
            return "retry"
        return outcome

    async def _close_when_done(self, engine: TranslationEngine) -> None:
        """Close the engine when the pipe closes, or `drain_s` after input ends
        (so the last words still get translated)."""
        closed = asyncio.create_task(self._closed.wait())
        done = asyncio.create_task(self._input_done.wait())
        try:
            finished, _ = await asyncio.wait(
                {closed, done}, return_when=asyncio.FIRST_COMPLETED
            )
            if done in finished and not self._closed.is_set():
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(self._closed.wait(), timeout=self._drain_s)
            await _safe_close(engine)
        finally:
            closed.cancel()
            done.cancel()

    async def _close_engine(self) -> None:
        engine, self._engine = self._engine, None
        if engine is not None:
            await _safe_close(engine)

    # --- audio in -----------------------------------------------------------

    async def _read_audio(self) -> None:
        try:
            async for chunk in self._audio_in:
                if self._closed.is_set():
                    break
                async with self._push_lock:
                    self._recent.append(chunk)
                    engine = self._engine
                    if engine is None:
                        continue
                    try:
                        await engine.push_audio(chunk)
                    except Exception as exc:
                        logger.warning("engine push failed: %s", type(exc).__name__)
                        self._engine = None
                        self._engine_failed = True
                        await _safe_close(engine)
                        continue
                await self._push_ok()
        finally:
            self._input_done.set()

    async def _push_ok(self) -> None:
        if self._status != "active":
            self._failures = 0
            await self._set_status("active")

    # --- captions and status -----------------------------------------------

    async def _tick(self) -> None:
        while True:
            await asyncio.sleep(0.1)
            await self._emit_captions(self._segmenter.tick(time.monotonic()))

    async def _emit_captions(self, updates: list[CaptionUpdate]) -> None:
        for update in updates:
            try:
                await self._on_caption(update)
            except Exception as exc:
                logger.debug("caption publish failed: %s", type(exc).__name__)

    async def _set_status(self, status: Status) -> None:
        if status == self._status:
            return
        self._status = status
        if self._on_status is not None:
            try:
                await self._on_status(status)
            except Exception as exc:
                logger.debug("status publish failed: %s", type(exc).__name__)


async def _safe_close(engine: TranslationEngine) -> None:
    with contextlib.suppress(Exception):
        await engine.close()


class LiveKitTranslationSession:
    """Connects a TranslationPipe to a LiveKit room."""

    def __init__(
        self,
        *,
        room: rtc.Room,
        speaker_identity: str,
        speaker_track: rtc.RemoteAudioTrack,
        source_lang: str,
        target_lang: str,
        factory: EngineFactory,
        instruction: str,
        on_segment: Callable[[SegmentRecord], None] | None = None,
    ) -> None:
        self._room = room
        self._speaker = speaker_identity
        self._source_lang = source_lang
        self._target = target_lang
        self._engine_label = factory.label
        self._on_segment = on_segment
        self._source = make_audio_source()
        self._track_sid: str | None = None
        self._task: asyncio.Task | None = None
        self._pipe = TranslationPipe(
            factory=factory,
            target=target_lang,
            instruction=instruction,
            audio_in=iter_pcm_chunks(speaker_track),
            on_audio=lambda pcm: push_pcm_to_source(self._source, pcm),
            on_caption=self._publish_caption,
            on_status=self._publish_status,
        )

    async def start(self) -> None:
        name = translation_track_name(self._speaker, self._target)
        track = rtc.LocalAudioTrack.create_audio_track(name, self._source)
        pub = await self._room.local_participant.publish_track(
            track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
        )
        self._track_sid = pub.sid
        logger.info("started %s", name)
        self._task = asyncio.create_task(self._pipe.run(), name=f"session/{name}")

    async def aclose(self) -> None:
        await self._pipe.close()
        if self._task is not None:
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._task
        if self._track_sid:
            with contextlib.suppress(Exception):
                await self._room.local_participant.unpublish_track(self._track_sid)
        with contextlib.suppress(Exception):
            await self._source.aclose()
        with contextlib.suppress(Exception):
            await self._room.local_participant.set_attributes(
                {agent_status_attr(self._speaker, self._target): ""}
            )
        logger.info("closed %s", translation_track_name(self._speaker, self._target))

    async def _publish_caption(self, update: CaptionUpdate) -> None:
        if update.kind == "end" and self._on_segment is not None:
            self._record(update)
        text = "" if update.kind == "end" else update.text
        attributes = {
            "target_lang": self._target,
            "source_identity": self._speaker,
            "segment_id": update.segment_id,
            "kind": update.kind,
            "final": "true" if update.final else "false",
        }
        writer = await self._room.local_participant.stream_text(
            topic=CAPTION_TOPIC, attributes=attributes
        )
        if text:
            await writer.write(text)
        await writer.aclose()

    def _record(self, update: CaptionUpdate) -> None:
        started_ago = max(0.0, time.monotonic() - update.started_at)
        spoken_at = datetime.fromtimestamp(time.time() - started_ago, tz=UTC)
        try:
            self._on_segment(  # type: ignore[misc]
                SegmentRecord(
                    id=update.segment_id,
                    participant_id=self._speaker,
                    source_lang=self._source_lang,
                    target_lang=self._target,
                    source_text=update.source_text,
                    target_text=update.target_text,
                    first_audio_ms=None,
                    engine=self._engine_label,
                    spoken_at=spoken_at.isoformat(),
                )
            )
        except Exception as exc:
            logger.debug("segment record failed: %s", type(exc).__name__)

    async def _publish_status(self, status: Status) -> None:
        await self._room.local_participant.set_attributes(
            {agent_status_attr(self._speaker, self._target): status}
        )
