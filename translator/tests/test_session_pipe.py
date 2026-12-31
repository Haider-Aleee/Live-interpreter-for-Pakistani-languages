"""TranslationPipe: engine lifecycle, captions, reconnects. No LiveKit, no network."""

import asyncio

from engines.base import EngineFactory
from engines.fake import FakeEngine
from pcm import silence, tone
from session import TranslationPipe

VOICE = tone(16000, 100)


async def audio(chunks, pause=0.0):
    for c in chunks:
        if pause:
            await asyncio.sleep(pause)
        yield c


class Recorder:
    def __init__(self):
        self.audio = []
        self.captions = []
        self.statuses = []

    async def on_audio(self, pcm):
        self.audio.append(pcm)

    async def on_caption(self, update):
        self.captions.append(update)

    async def on_status(self, status):
        self.statuses.append(status)


def factory_of(*engines):
    made = list(engines)
    built = []

    def build(_echo):
        engine = made.pop(0) if made else FakeEngine(delay_s=0)
        built.append(engine)
        return engine

    f = EngineFactory(label="fake", build=build)
    return f, built


def pipe(factory, chunks, rec, pause=0.001):
    return TranslationPipe(
        factory=factory,
        target="en",
        instruction="x",
        audio_in=audio(chunks, pause),
        on_audio=rec.on_audio,
        on_caption=rec.on_caption,
        on_status=rec.on_status,
        backoff_s=[0, 0, 0, 0],
        drain_s=0.2,
    )


async def test_audio_and_captions_flow_through():
    rec = Recorder()
    factory, built = factory_of(FakeEngine(delay_s=0))
    await asyncio.wait_for(pipe(factory, [VOICE] * 12, rec).run(), 3)
    assert built[0].target == "en"
    assert built[0].instruction == "x"
    assert rec.audio, "translated audio was forwarded"
    target = [c for c in rec.captions if c.kind == "target"]
    ends = [c for c in rec.captions if c.kind == "end"]
    assert target[0].text == "[fake translation]"
    assert ends[0].segment_id == target[0].segment_id
    assert ends[0].target_text == "[fake translation]"
    assert rec.statuses[0] == "active"


async def test_drop_reconnects_and_replays_recent_audio():
    rec = Recorder()
    factory, built = factory_of(FakeEngine(delay_s=0, drop_after_chunks=5))
    await asyncio.wait_for(pipe(factory, [VOICE] * 20, rec).run(), 3)
    assert len(built) == 2
    # The new engine first receives the buffered recent audio (up to 2 s).
    assert built[1].chunks_received >= 5
    assert rec.audio
    assert "reconnecting" in rec.statuses
    assert rec.statuses[-1] == "active"


async def test_three_failed_reconnects_pause_then_recover():
    rec = Recorder()
    failing = [FakeEngine(drop_after_chunks=0) for _ in range(4)]
    factory, built = factory_of(*failing)
    await asyncio.wait_for(pipe(factory, [VOICE] * 30, rec, pause=0.005).run(), 5)
    assert "paused" in rec.statuses
    assert rec.statuses[-1] == "active"
    assert len(built) >= 5


async def test_fatal_error_marks_translation_unavailable():
    rec = Recorder()
    factory, built = factory_of(FakeEngine(error_after_chunks=2))
    await asyncio.wait_for(pipe(factory, [VOICE] * 10, rec).run(), 3)
    assert rec.statuses[-1] == "unavailable"
    assert len(built) == 1


async def test_close_stops_the_pipe_and_closes_the_engine():
    rec = Recorder()
    factory, built = factory_of(FakeEngine(delay_s=0))
    p = pipe(factory, [silence(16000, 100)] * 1000, rec, pause=0.01)
    task = asyncio.create_task(p.run())
    await asyncio.sleep(0.1)
    await p.close()
    await asyncio.wait_for(task, 2)
    assert built[0].closed
