"""Summarise a language test run: sentences judged correct, missing English
words and median first-audio delay, by source language and echo setting.

    cd translator
    uv run python ../evals/summarise.py --run ../evals/out/<run id> \
        --scores ../evals/out/<run id>/score_sheet.csv [more filled sheets...]

Each filled score sheet counts: with two scorers, both judgements are added.
Missing English words come from the scorers when they filled that column,
otherwise from the automatic check (manifest words absent from the English text).
"""

from __future__ import annotations

import argparse
import csv
import statistics
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

TARGET_PERCENT_CORRECT = 85.0  # BUILD_PROMPT §1
TARGET_MEDIAN_FIRST_AUDIO_MS = 4000


@dataclass
class GroupSummary:
    source_lang: str
    echo: str
    clips: int
    errors: int
    sentences_total: int
    sentences_correct: int
    english_missing: int
    english_expected: int
    median_first_audio_ms: float | None

    @property
    def percent_correct(self) -> float | None:
        if self.sentences_total == 0:
            return None
        return round(100 * self.sentences_correct / self.sentences_total, 1)


def _read(path: Path) -> list[dict[str, str]]:
    with open(path, newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def _int(value: str | None) -> int | None:
    value = (value or "").strip()
    return int(value) if value else None


def _words(value: str | None) -> list[str]:
    return [w for w in (value or "").split(";") if w.strip()]


def summarise(results_path: Path, score_paths: Sequence[Path]) -> list[GroupSummary]:
    results = _read(results_path)
    scores: dict[str, list[dict[str, str]]] = defaultdict(list)
    for path in score_paths:
        for row in _read(path):
            if (
                _int(row.get("sentences_correct")) is not None
                or _int(row.get("english_words_missing")) is not None
            ):
                scores[row["item_id"]].append(row)

    groups: dict[tuple[str, str], list[dict[str, str]]] = defaultdict(list)
    for r in results:
        groups[(r["source_lang"], r["echo"])].append(r)

    out: list[GroupSummary] = []
    for (lang, echo), rows in groups.items():
        total = correct = missing = expected = errors = 0
        delays: list[int] = []
        for r in rows:
            if r.get("error"):
                errors += 1
            if (ms := _int(r.get("first_audio_ms"))) is not None:
                delays.append(ms)
            item_scores = scores.get(r["item_id"], [])
            for s in item_scores:
                c, t = _int(s.get("sentences_correct")), _int(s.get("sentences_total"))
                if c is not None and t is not None:
                    total += t
                    correct += c
            if r.get("target_lang") == "en" and _words(r.get("english_words")):
                expected += len(_words(r.get("english_words")))
                human = [
                    v
                    for s in item_scores
                    if (v := _int(s.get("english_words_missing"))) is not None
                ]
                if human:
                    missing += round(statistics.mean(human))
                else:
                    missing += len(_words(r.get("english_words_missing_auto")))
        out.append(
            GroupSummary(
                source_lang=lang,
                echo=echo,
                clips=len(rows),
                errors=errors,
                sentences_total=total,
                sentences_correct=correct,
                english_missing=missing,
                english_expected=expected,
                median_first_audio_ms=statistics.median(delays) if delays else None,
            )
        )
    return sorted(out, key=lambda g: (g.source_lang, g.echo != "on"))


def to_markdown(groups: Sequence[GroupSummary]) -> str:
    lines = [
        "| Source | Echo | Clips | Errors | Sentences correct | Missing English words | Median first audio (ms) |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    for g in groups:
        pct = g.percent_correct
        if pct is None:
            correct = "not scored"
        else:
            mark = "met" if pct >= TARGET_PERCENT_CORRECT else "missed"
            correct = f"{pct}% ({mark}) of {g.sentences_total}"
        english = (
            f"{g.english_missing} of {g.english_expected}"
            if g.english_expected
            else "n/a"
        )
        if g.median_first_audio_ms is None:
            delay = "n/a"
        else:
            mark = (
                "met"
                if g.median_first_audio_ms < TARGET_MEDIAN_FIRST_AUDIO_MS
                else "missed"
            )
            delay = f"{g.median_first_audio_ms:.0f} ({mark})"
        lines.append(
            f"| {g.source_lang} | {g.echo} | {g.clips} | {g.errors} | {correct} | {english} | {delay} |"
        )
    lines.append("")
    lines.append(
        f"Targets: at least {TARGET_PERCENT_CORRECT:.0f}% of sentences correct; median "
        f"first audio under {TARGET_MEDIAN_FIRST_AUDIO_MS} ms (on mobile data in Pakistan, "
        "which this tool does not simulate)."
    )
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--run", type=Path, required=True, help="a folder in evals/out/")
    p.add_argument(
        "--scores", type=Path, nargs="*", default=[], help="filled score sheets"
    )
    args = p.parse_args(argv)
    md = to_markdown(summarise(args.run / "results.csv", args.scores))
    (args.run / "summary.md").write_text(md + "\n", encoding="utf-8")
    print(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
