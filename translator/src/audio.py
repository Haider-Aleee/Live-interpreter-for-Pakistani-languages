"""Audio frame plumbing between LiveKit and the engine contract."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator

from livekit import rtc

from config import (
    AUDIO_CHANNELS,
    ENGINE_CHUNK_MS,
    ENGINE_INPUT_SAMPLE_RATE,
    ENGINE_OUTPUT_SAMPLE_RATE,
)

logger = logging.getLogger("translator.audio")


async def iter_pcm_chunks(track: rtc.RemoteAudioTrack) -> AsyncIterator[bytes]:
    """Yield the speaker's audio as 100 ms chunks of 16 kHz mono 16-bit PCM.
    Audio stays in memory only; it is never written anywhere."""
    stream = rtc.AudioStream(
        track,
        sample_rate=ENGINE_INPUT_SAMPLE_RATE,
        num_channels=AUDIO_CHANNELS,
        frame_size_ms=ENGINE_CHUNK_MS,
    )
    try:
        async for ev in stream:
            yield bytes(ev.frame.data)
    finally:
        await stream.aclose()


def make_audio_source() -> rtc.AudioSource:
    """An AudioSource for the engines' 24 kHz mono output."""
    return rtc.AudioSource(ENGINE_OUTPUT_SAMPLE_RATE, AUDIO_CHANNELS)


async def push_pcm_to_source(source: rtc.AudioSource, pcm_bytes: bytes) -> None:
    """Wrap a 24 kHz mono 16-bit PCM chunk in an AudioFrame and capture it."""
    samples = len(pcm_bytes) // 2
    if samples == 0:
        return
    frame = rtc.AudioFrame(
        data=pcm_bytes[: samples * 2],
        sample_rate=ENGINE_OUTPUT_SAMPLE_RATE,
        num_channels=AUDIO_CHANNELS,
        samples_per_channel=samples,
    )
    try:
        await source.capture_frame(frame)
    except Exception as exc:
        # The source can be closed concurrently when the session tears down.
        if "closed" in str(exc).lower() or "invalidstate" in str(exc).lower():
            logger.debug("AudioSource closed mid-capture; dropping frame")
        else:
            raise
