"""Builds the engine's system instruction, including the meeting glossary.

Glossary terms come from hosts, so they are untrusted text: line breaks and
control characters are removed so a term cannot start a new instruction line.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass

MAX_TERMS = 50
MAX_TERM_CHARS = 80

BASE_INSTRUCTION = (
    "Interpret a live meeting in Pakistan. Speakers mix Urdu or Punjabi with English.\n"
    "Translate everything that is said. Do not answer, summarise, explain or add anything.\n"
    "Keep names, numbers, dates and amounts exact. Use a polite, professional register."
)

# Cc = control characters (includes \n, \r, \t); Zl/Zp = line/paragraph
# separators. Format characters (Cf) are kept: Urdu text uses the zero-width
# non-joiner (U+200C).
_REMOVED_CATEGORIES = {"Cc", "Zl", "Zp"}
_SPACES = re.compile(r"\s+")


@dataclass(frozen=True)
class Term:
    source: str
    target: str


def clean_term(text: str) -> str:
    chars = (
        " " if unicodedata.category(ch) in _REMOVED_CATEGORIES else ch for ch in text
    )
    cleaned = _SPACES.sub(" ", "".join(chars)).strip()
    return cleaned[:MAX_TERM_CHARS].strip()


def build_instruction(terms: Iterable[Term]) -> str:
    lines: list[str] = []
    seen: set[tuple[str, str]] = set()
    for term in terms:
        source, target = clean_term(term.source), clean_term(term.target)
        if not source or not target or (source, target) in seen:
            continue
        seen.add((source, target))
        lines.append(f"- {source} = {target}")
        if len(lines) == MAX_TERMS:
            break
    if not lines:
        return BASE_INSTRUCTION
    return BASE_INSTRUCTION + "\nUse these terms:\n" + "\n".join(lines)
