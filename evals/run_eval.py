"""Language test tool: stream recorded clips through a translation engine at
real speaking speed and save what comes back.

Run from the repository root, inside the worker's virtual environment:

    cd translator
    uv run python ../evals/run_eval.py --manifest ../evals/manifest.csv

For each clip and each echo setting it saves the translated audio, both texts
and the first-audio delay, plus a blind score sheet for bilingual listeners.
Everything goes to evals/out/<run id>/, which git ignores. See evals/README.md.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import json
import re
import secrets
import subprocess
import sys
import time
import wave
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, ValidationError, field_validator

_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(_ROOT / "translator" / "src"))

from engines.base import (  # noqa: E402
    INPUT_CHUNK_MS,
    INPUT_SAMPLE_RATE,
    OUTPUT_SAMPLE_RATE,
    TranslationEngine,
)
from glossary import Term, build_instruction  # noqa: E402
from pcm import chunk_size, is_voiced, silence, split_chunks  # noqa: E402

CHUNK_BYTES = chunk_size(INPUT_SAMPLE_RATE, INPUT_CHUNK_MS)
CHUNKS_PER_SECOND = 1000 // INPUT_CHUNK_MS
# Speech counts as "starting" only after this much silence (BUILD_PROMPT §5).
MIN_SILENCE_BEFORE_SPEECH_MS = 500
# Paid-tier list price for gemini-4-live-translate, audio in + out, per minute
# (Gemini model page, read 2026-12-31). Used only for the cost warning.
GEMINI_USD_PER_MINUTE = 0.0368

Lang = Literal["ur", "pa", "en"]

RESULT_FIELDS = [
    "run_id",
    "item_id",
    "clip_id",
    "source_lang",
    "target_lang",
    "category",
    "echo",
    "engine",
    "model",
    "voice",
    "speed",
    "sentences",
    "english_words",
    "english_words_missing_auto",
    "source_text",
    "target_text",
    "first_audio_ms",
    "first_audio_from_clip_start_ms",
    "audio_out_seconds",
    "segments",
    "error",
    "audio_file",
]

SCORE_FIELDS = [
    "item_id",
    "clip_id",
    "source_lang",
    "target_lang",
    "category",
    "audio_file",
    "reference_text",
    "target_text",
    "sentences_total",
    "sentences_correct",
    "english_words_missing",
    "names_numbers_correct",
    "audio_problems",
    "scorer",
    "notes",
]


class ManifestRow(BaseModel):
    clip_id: str = Field(min_length=1, pattern=r"^[A-Za-z0-9_-]+$")
    file: str = Field(min_length=1)
    source_lang: Lang
    target_lang: Lang = "en"
    category: str = ""
    consent: str
    sentences: int | None = None
    english_words: list[str] = []
    reference_text: str = ""

    @field_validator("consent")
    @classmethod
    def _consent_given(cls, v: str) -> str:
        if v.strip().lower() != "yes":
            raise ValueError("consent must be 'yes' for every clip")
        return "yes"

    @field_validator("sentences", mode="before")
    @classmethod
    def _blank_sentences(cls, v: object) -> object:
        return None if v in ("", None) else v

    @field_validator("english_words", mode="before")
    @classmethod
    def _split_words(cls, v: object) -> object:
        if isinstance(v, str):
            return [w.strip() for w in v.split(";") if w.strip()]
        return v or []


def load_manifest(path: Path) -> list[ManifestRow]:
    rows: list[ManifestRow] = []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for line_no, raw in enumerate(csv.DictReader(f), start=2):
            try:
                rows.append(ManifestRow.model_validate(raw))
            except ValidationError as exc:
                raise ValueError(f"{path}:{line_no}: {exc}") from exc
    ids = [r.clip_id for r in rows]
    if len(ids) != len(set(ids)):
        raise ValueError(f"{path}: clip_id values must be unique")
    return rows


def decode_audio(path: Path) -> bytes:
    """Decode any audio file (wav, m4a, ogg, mp3...) to 16 kHz mono 16-bit PCM."""
    import av  # PyAV, a dev dependency of the worker; see evals/README.md

    out = bytearray()
    resampler = av.AudioResampler(format="s16", layout="mono", rate=INPUT_SAMPLE_RATE)
    with av.open(str(path)) as container:
        for frame in container.decode(audio=0):
            for resampled in resampler.resample(frame):
                out += resampled.to_ndarray().tobytes()
    for resampled in resampler.resample(None):
        out += resampled.to_ndarray().tobytes()
    return bytes(out)


def find_speech_start(chunks: Sequence[bytes]) -> int | None:
    """Index of the first voiced chunk that follows at least 500 ms of silence
    (or the start of the clip)."""
    needed = MIN_SILENCE_BEFORE_SPEECH_MS // INPUT_CHUNK_MS
    quiet = needed  # the clip start counts as silence
    for i, chunk in enumerate(chunks):
        if is_voiced(chunk):
            if quiet >= needed:
                return i
            quiet = 0
        else:
            quiet += 1
    return None


def missing_english_words(words: Sequence[str], target_text: str) -> list[str]:
    """English words from the manifest that do not appear in the translation."""
    text = target_text.lower()
    return [
        w
        for w in words
        if not re.search(r"(?<!\w)" + re.escape(w.lower()) + r"(?!\w)", text)
    ]


@dataclass
class ClipResult:
    source_text: str = ""
    target_text: str = ""
    audio_out: bytes = b""
    first_audio_ms: int | None = None
    first_audio_from_clip_start_ms: int | None = None
    segments: int = 0
    error: str | None = None
    _source: list[str] = field(default_factory=list, repr=False)
    _target: list[str] = field(default_factory=list, repr=False)


def _join(parts: list[str]) -> str:
    return re.sub(r"\s+", " ", "".join(parts)).strip()


async def stream_clip(
    engine: TranslationEngine,
    pcm: bytes,
    *,
    target: str,
    instruction: str,
    speed: float = 1.0,
    tail_s: float = 4.0,
    idle_s: float = 2.0,
    max_wait_s: float = 30.0,
) -> ClipResult:
    """Send `pcm` in 100 ms chunks at `speed` x real time, then `tail_s` of
    silence, and collect events until the engine has been quiet for `idle_s`."""
    clock = time.monotonic
    result = ClipResult()
    chunks = split_chunks(pcm, CHUNK_BYTES)
    speech_idx = find_speech_start(chunks)
    tail = [silence(INPUT_SAMPLE_RATE, INPUT_CHUNK_MS)] * int(
        tail_s * CHUNKS_PER_SECOND
    )
    clip_start: float | None = None
    speech_start: float | None = None
    last_activity = clock()

    def on_audio(now: float) -> None:
        if result.first_audio_from_clip_start_ms is not None or clip_start is None:
            return
        result.first_audio_from_clip_start_ms = round((now - clip_start) * 1000)
        if speech_start is not None and now >= speech_start:
            result.first_audio_ms = round((now - speech_start) * 1000)

    async def consume() -> None:
        nonlocal last_activity
        async for ev in engine.events():
            now = clock()
            last_activity = now
            if ev.kind == "audio" and ev.audio:
                on_audio(now)
                result.audio_out += ev.audio
            elif ev.kind == "source_text" and ev.text:
                result._source.append(ev.text)
            elif ev.kind == "target_text" and ev.text:
                result._target.append(ev.text)
            elif ev.kind == "segment_end":
                result.segments += 1
                result._source.append(" ")
                result._target.append(" ")
            elif ev.kind == "error":
                result.error = ev.text or "engine error"

    try:
        await engine.start(target, instruction)
    except Exception as exc:
        result.error = f"start failed: {type(exc).__name__}"
        return result

    receiver = asyncio.create_task(consume())
    interval = INPUT_CHUNK_MS / 1000 / speed
    t0 = clock()
    try:
        for i, chunk in enumerate(chunks + tail):
            wait = t0 + i * interval - clock()
            if wait > 0:
                await asyncio.sleep(wait)
            if receiver.done():
                break  # the engine ended the stream
            now = clock()
            if i == 0:
                clip_start = now
            if i == speech_idx:
                speech_start = now
            try:
                await engine.push_audio(chunk)
            except Exception as exc:
                result.error = result.error or f"push failed: {type(exc).__name__}"
                break
        last_activity = max(last_activity, clock())
        deadline = clock() + max_wait_s
        while not receiver.done() and clock() < deadline:
            if clock() - last_activity >= idle_s:
                break
            await asyncio.sleep(0.05)
    finally:
        await engine.close()
        try:
            await asyncio.wait_for(receiver, timeout=5)
        except (TimeoutError, asyncio.CancelledError):
            receiver.cancel()

    result.source_text = _join(result._source)
    result.target_text = _join(result._target)
    return result


def _write_wav(path: Path, pcm: bytes, rate: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)


def _git_commit() -> str:
    try:
        return subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            capture_output=True,
            text=True,
            cwd=_ROOT,
            check=True,
        ).stdout.strip()
    except Exception:
        return ""


def _new_run_dir(out_dir: Path, engine_name: str) -> tuple[str, Path]:
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    run_id = f"{stamp}-{engine_name}"
    run_dir = out_dir / run_id
    n = 1
    while run_dir.exists():
        n += 1
        run_dir = out_dir / f"{run_id}-{n}"
    run_dir.mkdir(parents=True)
    return run_dir.name, run_dir


def load_glossary(path: Path | None) -> list[Term]:
    if path is None:
        return []
    with open(path, newline="", encoding="utf-8-sig") as f:
        return [Term(r["source"], r["target"]) for r in csv.DictReader(f)]


async def run(
    *,
    manifest: Path,
    out_dir: Path,
    echo_settings: Sequence[bool],
    engine_factory: Callable[[bool], TranslationEngine],
    engine_name: str,
    model: str = "",
    voice: str = "",
    clips_dir: Path | None = None,
    glossary: Path | None = None,
    speed: float = 1.0,
    tail_s: float = 4.0,
    idle_s: float = 2.0,
    limit: int | None = None,
    log: Callable[[str], None] = lambda _msg: None,
) -> Path:
    rows = load_manifest(manifest)[:limit]
    clips_dir = clips_dir or manifest.parent
    instruction = build_instruction(load_glossary(glossary))
    run_id, run_dir = _new_run_dir(out_dir, engine_name)
    (run_dir / "run.json").write_text(
        json.dumps(
            {
                "run_id": run_id,
                "engine": engine_name,
                "model": model,
                "voice": voice,
                "echo_settings": ["on" if e else "off" for e in echo_settings],
                "speed": speed,
                "tail_s": tail_s,
                "git_commit": _git_commit(),
                "manifest": manifest.name,
                "instruction": instruction,
            },
            ensure_ascii=False,
            indent=2,
        ),
        encoding="utf-8",
    )

    results: list[dict[str, object]] = []
    for row in rows:
        pcm = decode_audio(clips_dir / row.file)
        for echo in echo_settings:
            item_id = secrets.token_hex(3)
            log(f"{row.clip_id} echo={'on' if echo else 'off'} -> item {item_id}")
            res = await stream_clip(
                engine_factory(echo),
                pcm,
                target=row.target_lang,
                instruction=instruction,
                speed=speed,
                tail_s=tail_s,
                idle_s=idle_s,
            )
            audio_file = f"audio/{item_id}.wav"
            _write_wav(run_dir / audio_file, res.audio_out, OUTPUT_SAMPLE_RATE)
            missing = (
                missing_english_words(row.english_words, res.target_text)
                if row.target_lang == "en"
                else []
            )
            results.append(
                {
                    "run_id": run_id,
                    "item_id": item_id,
                    "clip_id": row.clip_id,
                    "source_lang": row.source_lang,
                    "target_lang": row.target_lang,
                    "category": row.category,
                    "echo": "on" if echo else "off",
                    "engine": engine_name,
                    "model": model,
                    "voice": voice,
                    "speed": speed,
                    "sentences": row.sentences or "",
                    "english_words": ";".join(row.english_words),
                    "english_words_missing_auto": ";".join(missing),
                    "source_text": res.source_text,
                    "target_text": res.target_text,
                    "first_audio_ms": res.first_audio_ms
                    if res.first_audio_ms is not None
                    else "",
                    "first_audio_from_clip_start_ms": res.first_audio_from_clip_start_ms
                    if res.first_audio_from_clip_start_ms is not None
                    else "",
                    "audio_out_seconds": round(
                        len(res.audio_out) / 2 / OUTPUT_SAMPLE_RATE, 2
                    ),
                    "segments": res.segments,
                    "error": res.error or "",
                    "audio_file": audio_file,
                }
            )

    with open(run_dir / "results.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=RESULT_FIELDS)
        writer.writeheader()
        writer.writerows(results)

    manifest_by_id = {r.clip_id: r for r in rows}
    sheet = sorted(results, key=lambda r: str(r["item_id"]))  # shuffles settings
    with open(run_dir / "score_sheet.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=SCORE_FIELDS)
        writer.writeheader()
        for r in sheet:
            m = manifest_by_id[str(r["clip_id"])]
            writer.writerow(
                {
                    "item_id": r["item_id"],
                    "clip_id": r["clip_id"],
                    "source_lang": r["source_lang"],
                    "target_lang": r["target_lang"],
                    "category": r["category"],
                    "audio_file": r["audio_file"],
                    "reference_text": m.reference_text,
                    "target_text": r["target_text"],
                    "sentences_total": m.sentences or "",
                }
            )
    return run_dir


def _parse_args(argv: Sequence[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--manifest", type=Path, required=True)
    p.add_argument("--clips-dir", type=Path, help="default: the manifest's folder")
    p.add_argument("--out", type=Path, default=_ROOT / "evals" / "out")
    p.add_argument("--echo", choices=["both", "on", "off"], default="both")
    p.add_argument("--glossary", type=Path, help="CSV with source,target columns")
    p.add_argument("--speed", type=float, default=1.0, help="1.0 = real speaking speed")
    p.add_argument(
        "--tail", type=float, default=4.0, help="seconds of silence after each clip"
    )
    p.add_argument("--limit", type=int, help="only the first N clips")
    p.add_argument("--yes", action="store_true", help="skip the cost confirmation")
    return p.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    args = _parse_args(argv)
    from dotenv import load_dotenv

    load_dotenv(_ROOT / "translator" / ".env.local")
    from engines import EngineSettings, MissingSettingsError, create_engine

    try:
        settings = EngineSettings.from_env()
    except MissingSettingsError as exc:
        print(f"error: {exc} (set them in translator/.env.local)", file=sys.stderr)
        return 2

    echo_settings = {"both": [True, False], "on": [True], "off": [False]}[args.echo]
    rows = load_manifest(args.manifest)[: args.limit]
    if settings.engine == "gemini":
        clips_dir = args.clips_dir or args.manifest.parent
        seconds = sum(
            len(decode_audio(clips_dir / r.file)) / 2 / INPUT_SAMPLE_RATE + args.tail
            for r in rows
        ) * len(echo_settings)
        cost = seconds / 60 * GEMINI_USD_PER_MINUTE
        print(
            f"About {seconds / 60:.1f} minutes of Gemini streaming, roughly "
            f"${cost:.2f} at paid-tier list price."
        )
        if not args.yes and input("Continue? [y/N] ").strip().lower() != "y":
            return 1

    run_dir = asyncio.run(
        run(
            manifest=args.manifest,
            out_dir=args.out,
            echo_settings=echo_settings,
            engine_factory=lambda echo: create_engine(
                settings, echo_target_language=echo
            ),
            engine_name=settings.engine,
            model=settings.model if settings.engine == "gemini" else "",
            voice=settings.voice if settings.engine == "gemini" else "",
            clips_dir=args.clips_dir,
            glossary=args.glossary,
            speed=args.speed,
            tail_s=args.tail,
            limit=args.limit,
            log=print,
        )
    )
    print(f"Saved to {run_dir}")
    print(f"Score sheet: {run_dir / 'score_sheet.csv'}")
    print(f"Summary:     uv run python ../evals/summarise.py --run {run_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
