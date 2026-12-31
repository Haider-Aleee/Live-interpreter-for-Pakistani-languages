from segments import Segmenter


def ids():
    n = iter(range(100))
    return lambda: f"seg-{next(n)}"


def test_first_text_opens_a_segment_with_an_id():
    s = Segmenter(new_id=ids())
    (u,) = s.text("target", "Hello", now=0.0)
    assert (u.segment_id, u.kind, u.text, u.final) == (
        "seg-0",
        "target",
        "Hello",
        False,
    )


def test_engine_signal_ends_the_segment_with_full_texts():
    s = Segmenter(new_id=ids())
    s.text("source", "سلام", 0.0)
    s.text("target", "Hello", 0.1)
    s.text("target", " there", 0.2)
    (end,) = s.end(0.3)
    assert end.kind == "end" and end.final
    assert end.segment_id == "seg-0"
    assert end.source_text == "سلام"
    assert end.target_text == "Hello there"
    (u,) = s.text("target", "Next", 0.4)
    assert u.segment_id == "seg-1"


def test_quiet_for_800ms_ends_the_segment():
    s = Segmenter(new_id=ids())
    s.text("target", "Hello", 0.0)
    assert s.tick(0.79) == []
    (end,) = s.tick(0.8)
    assert end.kind == "end"
    assert s.tick(2.0) == []


def test_new_text_resets_the_quiet_timer():
    s = Segmenter(new_id=ids())
    s.text("target", "a", 0.0)
    s.text("target", "b", 0.7)
    assert s.tick(1.2) == []
    assert len(s.tick(1.5)) == 1


def test_end_without_open_segment_does_nothing():
    s = Segmenter(new_id=ids())
    assert s.end(0.0) == []
    assert s.flush() == []


def test_empty_text_is_ignored():
    s = Segmenter(new_id=ids())
    assert s.text("target", "", 0.0) == []
    assert s.end(0.1) == []
