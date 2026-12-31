import csv

import summarise


def write_csv(path, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def result(clip, lang, echo, ms, words="", missing=""):
    return {
        "item_id": f"{clip}-{echo}",
        "clip_id": clip,
        "source_lang": lang,
        "target_lang": "en" if lang != "en" else "ur",
        "category": "x",
        "echo": echo,
        "first_audio_ms": ms,
        "english_words": words,
        "english_words_missing_auto": missing,
        "error": "",
    }


def score(clip, echo, total, correct, missing=""):
    return {
        "item_id": f"{clip}-{echo}",
        "clip_id": clip,
        "sentences_total": total,
        "sentences_correct": correct,
        "english_words_missing": missing,
    }


def test_groups_by_language_and_echo(tmp_path):
    write_csv(
        tmp_path / "results.csv",
        [
            result("a", "ur", "on", "1000", "meeting;budget", "budget"),
            result("b", "ur", "on", "3000", "office", ""),
            result("c", "ur", "on", "2000"),
            result("a", "ur", "off", "900", "meeting;budget", "meeting;budget"),
        ],
    )
    write_csv(
        tmp_path / "scores.csv",
        [score("a", "on", 2, 2), score("b", "on", 2, 1), score("a", "off", 2, 0)],
    )
    rows = summarise.summarise(tmp_path / "results.csv", [tmp_path / "scores.csv"])
    on = next(r for r in rows if r.source_lang == "ur" and r.echo == "on")
    assert on.clips == 3
    assert on.sentences_total == 4
    assert on.sentences_correct == 3
    assert on.percent_correct == 75.0
    assert on.median_first_audio_ms == 2000
    assert (on.english_missing, on.english_expected) == (1, 3)
    off = next(r for r in rows if r.echo == "off")
    assert (off.english_missing, off.english_expected) == (2, 2)
    assert off.percent_correct == 0.0


def test_scorer_count_overrides_automatic_english_check(tmp_path):
    write_csv(
        tmp_path / "results.csv",
        [result("a", "ur", "on", "1000", "meeting", "meeting")],
    )
    write_csv(tmp_path / "scores.csv", [score("a", "on", 1, 1, missing="0")])
    (row,) = summarise.summarise(tmp_path / "results.csv", [tmp_path / "scores.csv"])
    assert row.english_missing == 0


def test_unscored_and_failed_clips(tmp_path):
    failed = result("b", "pa", "on", "")
    failed["error"] = "RuntimeError"
    write_csv(tmp_path / "results.csv", [result("a", "pa", "on", "1500"), failed])
    (row,) = summarise.summarise(tmp_path / "results.csv", [])
    assert row.percent_correct is None
    assert row.errors == 1
    assert row.median_first_audio_ms == 1500


def test_markdown_marks_targets(tmp_path):
    write_csv(tmp_path / "results.csv", [result("a", "ur", "on", "5000")])
    write_csv(tmp_path / "scores.csv", [score("a", "on", 10, 9)])
    md = summarise.to_markdown(
        summarise.summarise(tmp_path / "results.csv", [tmp_path / "scores.csv"])
    )
    assert "90.0% (met)" in md
    assert "5000 (missed)" in md
