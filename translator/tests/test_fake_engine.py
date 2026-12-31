import asyncio

import pytest

from engines.fake import FakeEngine
from pcm import chunk_size, silence, tone

VOICE_100MS = tone(16000, 100)
SILENCE_100MS = silence(16000, 100)


async def collect(engine, timeout=2.0):
    events = []

    async def run():
        async for ev in engine.events():
            events.append(ev)

    await asyncio.wait_for(run(), timeout)
    return events


async def test_one_segment_per_second_of_speech():
    engine = FakeEngine(delay_s=0.01)
    await engine.start("en", "instruction")
    for _ in range(10):
        await engine.push_audio(VOICE_100MS)
    await asyncio.sleep(0.05)
    await engine.close()
    kinds = [e.kind for e in await collect(engine)]
    assert kinds == ["source_text", "audio", "target_text", "segment_end"]


async def test_audio_is_24khz_tone():
    engine = FakeEngine(delay_s=0)
    await engine.start("en", "")
    for _ in range(10):
        await engine.push_audio(VOICE_100MS)
    await asyncio.sleep(0.02)
    await engine.close()
    audio = [e for e in await collect(engine) if e.kind == "audio"]
    assert len(audio) == 1
    assert len(audio[0].audio) == chunk_size(24000, 300)


async def test_silence_produces_nothing():
    engine = FakeEngine(delay_s=0)
    await engine.start("en", "")
    for _ in range(30):
        await engine.push_audio(SILENCE_100MS)
    await engine.close()
    assert await collect(engine) == []


async def test_delay_is_applied():
    engine = FakeEngine(delay_s=0.2)
    await engine.start("en", "")
    for _ in range(10):
        await engine.push_audio(VOICE_100MS)
    await asyncio.sleep(0.05)
    await engine.close()  # closed before the delay ran out: nothing emitted
    assert await collect(engine) == []


async def test_simulated_drop_is_retryable_and_rejects_more_audio():
    engine = FakeEngine(drop_after_chunks=3)
    await engine.start("en", "")
    for _ in range(3):
        await engine.push_audio(VOICE_100MS)
    with pytest.raises(ConnectionError):
        await engine.push_audio(VOICE_100MS)
    events = await collect(engine)
    assert events[-1].kind == "error"
    assert events[-1].retryable is True


async def test_simulated_error_is_not_retryable():
    engine = FakeEngine(error_after_chunks=2)
    await engine.start("en", "")
    await engine.push_audio(VOICE_100MS)
    await engine.push_audio(VOICE_100MS)
    events = await collect(engine)
    assert [e.kind for e in events] == ["error"]
    assert events[0].retryable is False


async def test_push_before_start_fails():
    with pytest.raises(RuntimeError):
        await FakeEngine().push_audio(VOICE_100MS)
