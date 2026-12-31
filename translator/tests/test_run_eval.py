"""Language test tool (evals/run_eval.py), driven by the fake engine."""

import csv
import wave
from pathlib import Path

import pytest
import run_eval

from engines.fake import FakeEngine
from pcm import silence, split_chunks, tone


def write_wav(path: Path, pcm: bytes, rate: int, channels: int = 1) -> None:
    with wave.open(str(path), "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)


MANIFEST_HEADER = (
    "clip_id,file,source_lang,target_lang,category,consent,sentences,"
    "english_words,reference_text\n"
)


def test_manifest_rejects_clips_without_consent(tmp_path):
    m = tmp_path / "m.csv"
    m.write_text(
        MANIFEST_HEADER + "c1,a.wav,ur,en,plain_urdu,no,1,,\n", encoding="utf-8"
    )
    with pytest.raises(ValueError, match="consent"):
        run_eval.load_manifest(m)


def test_manifest_rejects_unknown_language(tmp_path):
    m = tmp_path / "m.csv"
    m.write_text(
        MANIFEST_HEADER + "c1,a.wav,hi,en,plain_urdu,yes,1,,\n", encoding="utf-8"
    )
    with pytest.raises(ValueError):
        run_eval.load_manifest(m)


def test_manifest_parses_english_words(tmp_path):
    m = tmp_path / "m.csv"
    m.write_text(
        MANIFEST_HEADER + "c1,a.wav,ur,en,mixed_urdu_english,yes,2,meeting; budget,\n",
        encoding="utf-8",
    )
    (row,) = run_eval.load_manifest(m)
    assert row.english_words == ["meeting", "budget"]
    assert row.sentences == 2


def test_decode_converts_any_wav_to_16khz_mono(tmp_path):
    path = tmp_path / "stereo48k.wav"
    one_second_stereo = tone(48000, 1000) * 2  # interleaving is irrelevant here
    write_wav(path, one_second_stereo, 48000, channels=2)
    pcm = run_eval.decode_audio(path)
    assert abs(len(pcm) - 32000) <= 3200  # about 1 s of 16 kHz 16-bit mono


def test_speech_start_after_leading_silence():
    chunks = split_chunks(silence(16000, 700) + tone(16000, 500), 3200)
    assert run_eval.find_speech_start(chunks) == 7


def test_speech_start_none_for_silence():
    assert run_eval.find_speech_start(split_chunks(silence(16000, 500), 3200)) is None


async def test_stream_clip_measures_first_audio_and_collects_text():
    pcm = silence(16000, 500) + tone(16000, 1500)
    engine = FakeEngine(delay_s=0.05)
    result = await run_eval.stream_clip(
        engine, pcm, target="en", instruction="x", speed=20, tail_s=0.5, idle_s=0.3
    )
    assert result.error is None
    assert result.source_text == "[fake source]"
    assert result.target_text == "[fake translation]"
    assert result.segments == 1
    assert result.first_audio_ms is not None and result.first_audio_ms >= 0
    assert len(result.audio_out) > 0


async def test_stream_clip_records_engine_errors():
    engine = FakeEngine(error_after_chunks=2)
    result = await run_eval.stream_clip(
        engine,
        tone(16000, 1000),
        target="en",
        instruction="",
        speed=50,
        tail_s=0,
        idle_s=0.1,
    )
    assert result.error is not None
    assert result.first_audio_ms is None


async def test_run_writes_audio_results_and_score_sheet(tmp_path):
    clips = tmp_path / "clips"
    clips.mkdir()
    write_wav(clips / "a.wav", silence(16000, 300) + tone(16000, 1200), 16000)
    manifest = tmp_path / "manifest.csv"
    manifest.write_text(
        MANIFEST_HEADER
        + 'a1,a.wav,ur,en,mixed_urdu_english,yes,1,meeting,"آج meeting ہے"\n',
        encoding="utf-8",
    )
    out = tmp_path / "out"

    run_dir = await run_eval.run(
        manifest=manifest,
        clips_dir=clips,
        out_dir=out,
        echo_settings=[True, False],
        engine_factory=lambda echo: FakeEngine(delay_s=0.01),
        engine_name="fake",
        speed=20,
        tail_s=0.3,
        idle_s=0.2,
    )

    with open(run_dir / "results.csv", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    assert [(r["clip_id"], r["echo"]) for r in rows] == [("a1", "on"), ("a1", "off")]
    assert rows[0]["target_text"] == "[fake translation]"
    assert rows[0]["english_words_missing_auto"] == "meeting"
    audio = run_dir / rows[0]["audio_file"]
    with wave.open(str(audio)) as w:
        assert w.getframerate() == 24000
    with open(run_dir / "score_sheet.csv", encoding="utf-8") as f:
        sheet = list(csv.DictReader(f))
    assert len(sheet) == 2
    # Blind scoring: listeners see item ids, never the echo setting.
    assert "echo" not in sheet[0]
    assert {r["item_id"] for r in sheet} == {r["item_id"] for r in rows}
    assert all(r["audio_file"].endswith(r["item_id"] + ".wav") for r in sheet)
    assert sheet[0]["sentences_total"] == "1"
    assert sheet[0]["sentences_correct"] == ""
