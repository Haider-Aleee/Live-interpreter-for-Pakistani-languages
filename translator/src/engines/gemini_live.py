"""Gemini Live Translate engine (BidiGenerateContent over google-genai, v1beta).

Settings checked against the Gemini Live Translate guide and the installed
google-genai source on 2026-12-31:
- model `gemini-4-live-translate`; 16 kHz PCM in, 24 kHz PCM out;
- `translation_config` (target language, echo) and `speech_config` (preset
  voice) are both sent inside `setup.generationConfig`;
- input and output transcription are both supported;
- the system instruction is read only when the session opens;
- no text input and no tools.

A preset voice is mandatory: without one Gemini copies the speaker's voice,
which we have no consent for.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import logging
from collections.abc import AsyncIterator, Mapping

from google import genai
from google.genai import errors, types

from engines.base import (
    INPUT_SAMPLE_RATE,
    EngineEvent,
    EngineFactory,
    parse_bool,
    require,
)

logger = logging.getLogger("translator.engine.gemini")

INPUT_MIME = f"audio/pcm;rate={INPUT_SAMPLE_RATE}"
DEFAULT_MODEL = "gemini-4-live-translate"

# WebSocket close codes that mean "our request is wrong": retrying won't help.
_FATAL_CLOSE_CODES = {1007, 400, 401, 403, 404}


class GeminiLiveEngine:
    def __init__(
        self,
        *,
        api_key: str,
        model: str,
        voice: str,
        echo_target_language: bool,
    ) -> None:
        if not voice or not voice.strip():
            raise ValueError(
                "GEMINI_VOICE must name a preset voice; without one Gemini "
                "copies the speaker's voice"
            )
        if not api_key:
            raise ValueError("GEMINI_API_KEY is required")
        self._api_key = api_key
        self._model = model
        self._voice = voice.strip()
        self._echo = echo_target_language

        self._queue: asyncio.Queue[EngineEvent | None] = asyncio.Queue()
        self._stack: contextlib.AsyncExitStack | None = None
        self._session = None
        self._receiver: asyncio.Task | None = None
        self._ended = False

    def build_config(self, target: str, instruction: str) -> types.LiveConnectConfig:
        return types.LiveConnectConfig(
            response_modalities=[types.Modality.AUDIO],
            translation_config=types.TranslationConfig(
                target_language_code=target,
                echo_target_language=self._echo,
            ),
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(
                        voice_name=self._voice
                    )
                )
            ),
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
            system_instruction=types.Content(parts=[types.Part(text=instruction)])
            if instruction
            else None,
        )

    async def start(self, target: str, instruction: str) -> None:
        client = genai.Client(
            api_key=self._api_key, http_options={"api_version": "v1beta"}
        )
        self._stack = contextlib.AsyncExitStack()
        self._session = await self._stack.enter_async_context(
            client.aio.live.connect(
                model=self._model, config=self.build_config(target, instruction)
            )
        )
        self._receiver = asyncio.create_task(self._receive_loop(), name="gemini-recv")

    async def push_audio(self, pcm_16k: bytes) -> None:
        if self._session is None:
            raise RuntimeError("push_audio before start")
        await self._session.send_realtime_input(
            audio=types.Blob(data=pcm_16k, mime_type=INPUT_MIME)
        )

    async def _receive_loop(self) -> None:
        try:
            # session.receive() returns after each completed turn, so loop.
            while True:
                async for msg in self._session.receive():
                    if msg.go_away is not None:
                        logger.warning(
                            "gemini go_away time_left=%s", msg.go_away.time_left
                        )
                    for ev in map_message(msg):
                        self._queue.put_nowait(ev)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # report, never log speech or text
            code = getattr(exc, "code", None)
            logger.warning("gemini session ended: %s code=%s", type(exc).__name__, code)
            self._queue.put_nowait(
                EngineEvent(
                    "error",
                    text=f"{type(exc).__name__} code={code}",
                    retryable=_is_retryable(exc),
                )
            )
        finally:
            self._end()

    def _end(self) -> None:
        if not self._ended:
            self._ended = True
            self._queue.put_nowait(None)

    async def events(self) -> AsyncIterator[EngineEvent]:
        while (ev := await self._queue.get()) is not None:
            yield ev

    async def close(self) -> None:
        if self._receiver is not None:
            self._receiver.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self._receiver
        if self._stack is not None:
            with contextlib.suppress(Exception):
                await self._stack.aclose()
        self._session = None
        self._end()


def _is_retryable(exc: BaseException) -> bool:
    if isinstance(exc, errors.APIError):
        return exc.code not in _FATAL_CLOSE_CODES
    return isinstance(exc, (ConnectionError, OSError, TimeoutError))


def _audio_bytes(data: bytes | str | None) -> bytes:
    if not data:
        return b""
    if isinstance(data, str):
        return base64.b64decode(data)
    return data


def map_message(msg: types.LiveServerMessage) -> list[EngineEvent]:
    """Translate one server message into engine events, in a stable order:
    source text, audio, target text, segment end."""
    sc = msg.server_content
    if sc is None:
        return []
    events: list[EngineEvent] = []
    if sc.input_transcription and sc.input_transcription.text:
        events.append(EngineEvent("source_text", text=sc.input_transcription.text))
    if sc.model_turn and sc.model_turn.parts:
        for part in sc.model_turn.parts:  # process every part
            if part.inline_data:
                pcm = _audio_bytes(part.inline_data.data)
                if pcm:
                    events.append(EngineEvent("audio", audio=pcm))
    if sc.output_transcription and sc.output_transcription.text:
        events.append(EngineEvent("target_text", text=sc.output_transcription.text))
    finished = bool(sc.output_transcription and sc.output_transcription.finished)
    if sc.turn_complete or finished:
        events.append(EngineEvent("segment_end"))
    return events


def factory_from_env(env: Mapping[str, str]) -> EngineFactory:
    """Settings: GEMINI_API_KEY and GEMINI_VOICE (required), GEMINI_MODEL,
    ECHO_TARGET_LANGUAGE (default true)."""
    values = require(env, "GEMINI_API_KEY", "GEMINI_VOICE")
    model = env.get("GEMINI_MODEL", "").strip() or DEFAULT_MODEL
    default_echo = parse_bool(env.get("ECHO_TARGET_LANGUAGE"), True)

    def build(echo: bool | None) -> GeminiLiveEngine:
        return GeminiLiveEngine(
            api_key=values["GEMINI_API_KEY"],
            model=model,
            voice=values["GEMINI_VOICE"],
            echo_target_language=default_echo if echo is None else echo,
        )

    return EngineFactory(label=f"gemini:{model}", build=build)
