"""Splits engine text into caption lines (segments), BUILD_PROMPT §5.

A segment ends on the engine's own signal, or after 800 ms with no new text.
Each segment gets a UUID that travels with its captions, so a listener's flag
can refer to it. Pure logic: the caller passes the current time.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

QUIET_ENDS_SEGMENT_S = 0.8


@dataclass(frozen=True)
class CaptionUpdate:
    segment_id: str
    kind: Literal["source", "target", "end"]
    text: str = ""  # the new piece, for "source" and "target"
    final: bool = False
    # Full texts, set on the "end" update only.
    source_text: str = ""
    target_text: str = ""
    started_at: float = 0.0


class Segmenter:
    def __init__(
        self,
        quiet_s: float = QUIET_ENDS_SEGMENT_S,
        new_id: Callable[[], str] = lambda: str(uuid.uuid4()),
    ) -> None:
        self._quiet_s = quiet_s
        self._new_id = new_id
        self._id: str | None = None
        self._started_at = 0.0
        self._last_text_at = 0.0
        self._source: list[str] = []
        self._target: list[str] = []

    @property
    def open_segment_id(self) -> str | None:
        return self._id

    def text(
        self, kind: Literal["source", "target"], text: str, now: float
    ) -> list[CaptionUpdate]:
        if not text:
            return []
        if self._id is None:
            self._id = self._new_id()
            self._started_at = now
        self._last_text_at = now
        (self._source if kind == "source" else self._target).append(text)
        return [CaptionUpdate(self._id, kind, text=text, started_at=self._started_at)]

    def end(self, now: float) -> list[CaptionUpdate]:
        return self.flush()

    def tick(self, now: float) -> list[CaptionUpdate]:
        if self._id is not None and now - self._last_text_at >= self._quiet_s:
            return self.flush()
        return []

    def flush(self) -> list[CaptionUpdate]:
        if self._id is None:
            return []
        update = CaptionUpdate(
            self._id,
            "end",
            final=True,
            source_text=_join(self._source),
            target_text=_join(self._target),
            started_at=self._started_at,
        )
        self._id = None
        self._source, self._target = [], []
        return [update]


def _join(parts: list[str]) -> str:
    return " ".join("".join(parts).split())
