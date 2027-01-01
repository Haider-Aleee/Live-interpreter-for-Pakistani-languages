"""SegmentRecorder: batches finished caption lines to the web app's internal API."""

import asyncio

from transcript import SegmentRecord, SegmentRecorder


class FakeApi:
    def __init__(self, fail_times=0):
        self.batches = []
        self.fail_times = fail_times

    async def post_segments(self, meeting_id, segments):
        if self.fail_times:
            self.fail_times -= 1
            raise ConnectionError("down")
        self.batches.append((meeting_id, segments))


def seg(i, text="hello"):
    return SegmentRecord(
        id=f"00000000-0000-4000-8000-{i:012d}",
        participant_id="p1",
        source_lang="ur",
        target_lang="en",
        source_text="سلام",
        target_text=text,
        first_audio_ms=None,
        engine="fake",
        spoken_at="2027-01-01T00:00:00+00:00",
    )


async def test_batches_segments_for_the_meeting():
    api = FakeApi()
    rec = SegmentRecorder(api, meeting_id="m1", save_text=True, flush_s=0.01)
    rec.start()
    rec.record(seg(1))
    rec.record(seg(2))
    await asyncio.sleep(0.05)
    await rec.aclose()
    sent = [s for _, batch in api.batches for s in batch]
    assert [s["id"] for s in sent] == [seg(1).id, seg(2).id]
    assert sent[0]["targetText"] == "hello"
    assert sent[0]["sourceLang"] == "ur"
    assert api.batches[0][0] == "m1"


async def test_text_is_never_sent_when_transcripts_are_off():
    api = FakeApi()
    rec = SegmentRecorder(api, meeting_id="m1", save_text=False, flush_s=0.01)
    rec.start()
    rec.record(seg(1, text="secret words"))
    await rec.aclose()
    (_, batch) = api.batches[0]
    assert batch[0]["sourceText"] is None
    assert batch[0]["targetText"] is None
    assert "secret" not in repr(api.batches)


async def test_failed_sends_are_retried_not_lost():
    api = FakeApi(fail_times=2)
    rec = SegmentRecorder(
        api, meeting_id="m1", save_text=True, flush_s=0.01, retry_s=0.01
    )
    rec.start()
    rec.record(seg(1))
    await asyncio.sleep(0.2)
    await rec.aclose()
    assert [s["id"] for _, b in api.batches for s in b] == [seg(1).id]


async def test_close_flushes_what_is_left():
    api = FakeApi()
    rec = SegmentRecorder(api, meeting_id="m1", save_text=True, flush_s=60)
    rec.start()
    rec.record(seg(1))
    await rec.aclose()
    assert len(api.batches) == 1


async def test_queue_is_bounded():
    api = FakeApi(fail_times=10_000)
    rec = SegmentRecorder(api, meeting_id="m1", save_text=True, max_queue=5)
    for i in range(8):
        rec.record(seg(i))
    assert rec.pending == 5
    assert rec.dropped == 3
