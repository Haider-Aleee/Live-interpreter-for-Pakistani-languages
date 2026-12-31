from pcm import chunk_size, is_voiced, rms, silence, split_chunks, tone


def test_chunk_size_is_100ms_of_16khz_16bit_mono():
    assert chunk_size(16000, 100) == 3200


def test_split_pads_the_last_chunk_with_silence():
    chunks = split_chunks(b"\x01\x00" * 2500, 3200)
    assert [len(c) for c in chunks] == [3200, 3200]
    assert chunks[1].endswith(b"\x00" * 1400)


def test_silence_is_not_voiced_and_tone_is():
    assert rms(silence(16000, 100)) == 0
    assert not is_voiced(silence(16000, 100))
    assert is_voiced(tone(16000, 100))


def test_tone_length():
    assert len(tone(24000, 300)) == 24000 * 3 // 10 * 2
