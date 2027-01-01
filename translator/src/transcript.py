"""Sends finished caption lines (segments) to the web app in batches.

When the meeting does not save transcripts, the text is removed here before
anything leaves the worker; the server removes it again (BUILD_PROMPT §7).
Segments are kept in memory only and never logged.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections import deque
from dataclasses import dataclass
from typing import Protocol

logger = logging.getLogger("translator.transcript")


@dataclass(frozen=True)
class SegmentRecord:
    id: str
    participant_id: str
    source_lang: str
    target_lang: str
    source_text: str
    target_text: str
    first_audio_ms: int | None
    engine: str
    spoken_at: str  # ISO 8601, UTC


class SegmentApi(Protocol):
    async def post_segments(self, meeting_id: str, segments: list[dict]) -> None: ...


class SegmentRecorder:
    def __init__(
        self,
        api: SegmentApi,
        *,
        meeting_id: str,
        save_text: bool,
        flush_s: float = 2.0,
        retry_s: float = 5.0,
        batch_size: int = 50,
        max_queue: int = 2000,
    ) -> None:
        self._api = api
        self._meeting_id = meeting_id
        self._save_text = save_text
        self._flush_s = flush_s
        self._retry_s = retry_s
        self._batch_size = batch_size
        self._queue: deque[dict] = deque()
        self._max_queue = max_queue
        self._task: asyncio.Task | None = None
        self._wake = asyncio.Event()
        self.dropped = 0

    @property
    def pending(self) -> int:
        return len(self._queue)

    def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="segment-recorder")

    def record(self, seg: SegmentRecord) -> None:
        if len(self._queue) >= self._max_queue:
            self._queue.popleft()
            self.dropped += 1
            logger.warning("segment queue full; dropped %d so far", self.dropped)
        self._queue.append(
            {
                "id": seg.id,
                "participantId": seg.participant_id,
                "sourceLang": seg.source_lang,
                "targetLang": seg.target_lang,
                "sourceText": seg.source_text if self._save_text else None,
                "targetText": seg.target_text if self._save_text else None,
                "firstAudioMs": seg.first_audio_ms,
                "engine": seg.engine,
                "spokenAt": seg.spoken_at,
            }
        )
        if len(self._queue) >= self._batch_size:
            self._wake.set()

    async def _run(self) -> None:
        while True:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._wake.wait(), timeout=self._flush_s)
            self._wake.clear()
            if not await self._flush():
                await asyncio.sleep(self._retry_s)

    async def _flush(self) -> bool:
        while self._queue:
            batch = list(self._queue)[: self._batch_size]
            try:
                await self._api.post_segments(self._meeting_id, batch)
            except Exception as exc:
                logger.warning("saving segments failed: %s", type(exc).__name__)
                return False
            for _ in batch:
                self._queue.popleft()
        return True

    async def aclose(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
        for _ in range(3):  # a last attempt, then give up
            if await self._flush():
                return
            await asyncio.sleep(min(self._retry_s, 1.0))
        if self._queue:
            logger.warning("%d segments not saved at shutdown", len(self._queue))
