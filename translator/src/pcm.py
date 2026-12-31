"""Pure helpers for 16-bit little-endian mono PCM. No LiveKit imports, so the
eval tool and tests can use them without a room."""

from __future__ import annotations

import math
from array import array

SAMPLE_WIDTH = 2  # bytes per 16-bit sample

# Below this RMS a 100 ms chunk counts as silence. Quiet speech on a phone
# microphone sits well above it; room noise usually sits below.
VOICED_RMS_THRESHOLD = 500.0


def chunk_size(sample_rate: int, ms: int) -> int:
    """Bytes in `ms` milliseconds of mono 16-bit audio."""
    return sample_rate * ms // 1000 * SAMPLE_WIDTH


def split_chunks(pcm: bytes, size: int) -> list[bytes]:
    """Split into fixed-size chunks, padding the last one with silence."""
    chunks = [pcm[i : i + size] for i in range(0, len(pcm), size)]
    if chunks and len(chunks[-1]) < size:
        chunks[-1] = chunks[-1] + b"\x00" * (size - len(chunks[-1]))
    return chunks


def rms(pcm: bytes) -> float:
    samples = array("h")
    samples.frombytes(pcm[: len(pcm) - len(pcm) % SAMPLE_WIDTH])
    if not samples:
        return 0.0
    return math.sqrt(sum(s * s for s in samples) / len(samples))


def is_voiced(pcm: bytes, threshold: float = VOICED_RMS_THRESHOLD) -> bool:
    return rms(pcm) >= threshold


def silence(sample_rate: int, ms: int) -> bytes:
    return b"\x00" * chunk_size(sample_rate, ms)


def tone(
    sample_rate: int, ms: int, freq: float = 440.0, amplitude: int = 8000
) -> bytes:
    n = chunk_size(sample_rate, ms) // SAMPLE_WIDTH
    samples = array(
        "h",
        (
            int(amplitude * math.sin(2 * math.pi * freq * i / sample_rate))
            for i in range(n)
        ),
    )
    return samples.tobytes()
