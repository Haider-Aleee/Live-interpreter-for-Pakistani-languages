"""The worker's only route to meeting data: the web app's internal API.

The worker holds no database credentials (BUILD_PROMPT §3). It authenticates
with INTERNAL_API_SECRET, sent as a bearer token. Uses only the standard
library, run in a thread so it never blocks the event loop.
"""

from __future__ import annotations

import asyncio
import json
import re
import urllib.error
import urllib.request
from typing import Literal

from pydantic import BaseModel, Field

from glossary import Term

_ID = re.compile(r"^[A-Za-z0-9-]{1,64}$")


class MeetingNotFoundError(LookupError):
    pass


class _GlossaryTerm(BaseModel):
    source: str
    target: str


class MeetingConfig(BaseModel):
    id: str
    mode: Literal["online", "room"]
    status: Literal["open", "ended"]
    save_transcript: bool = Field(alias="saveTranscript")
    glossary_terms: list[_GlossaryTerm] = Field(alias="glossary", default_factory=list)

    @property
    def glossary(self) -> list[Term]:
        return [Term(t.source, t.target) for t in self.glossary_terms]


class InternalApi:
    def __init__(self, *, base_url: str, secret: str, timeout_s: float = 5.0) -> None:
        self._base = base_url.rstrip("/")
        self._secret = secret
        self._timeout = timeout_s

    def _url(self, meeting_id: str) -> str:
        if not _ID.match(meeting_id):
            raise ValueError("invalid meeting id")
        return f"{self._base}/api/internal/meetings/{meeting_id}"

    async def get_meeting(self, meeting_id: str) -> MeetingConfig:
        url = self._url(meeting_id)
        data = await asyncio.to_thread(self._get_json, url)
        return MeetingConfig.model_validate(data)

    async def post_segments(self, meeting_id: str, segments: list[dict]) -> None:
        url = f"{self._base}/api/internal/segments"
        body = json.dumps({"meetingId": meeting_id, "segments": segments}).encode(
            "utf-8"
        )
        await asyncio.to_thread(self._post_json, url, body)

    def _post_json(self, url: str, body: bytes) -> None:
        req = urllib.request.Request(
            url,
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self._secret}",
                "Content-Type": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=self._timeout) as resp:
            resp.read()

    def _get_json(self, url: str) -> object:
        req = urllib.request.Request(
            url,
            headers={
                "Authorization": f"Bearer {self._secret}",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=self._timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                raise MeetingNotFoundError(url) from exc
            raise
