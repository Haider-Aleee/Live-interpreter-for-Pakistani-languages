"""Engine selection: ENGINE=gemini|fake, plus the settings each engine needs."""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass

from engines.base import EngineEvent, TranslationEngine

DEFAULT_GEMINI_MODEL = "gemini-4-live-translate"
ENGINES = ("gemini", "fake")

__all__ = [
    "EngineEvent",
    "EngineSettings",
    "MissingSettingsError",
    "TranslationEngine",
    "create_engine",
]


class MissingSettingsError(RuntimeError):
    def __init__(self, missing: list[str]) -> None:
        self.missing = missing
        super().__init__("missing required settings: " + ", ".join(missing))


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class EngineSettings:
    engine: str
    gemini_api_key: str = ""
    model: str = DEFAULT_GEMINI_MODEL
    voice: str = ""
    echo_target_language: bool = True

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> EngineSettings:
        env = os.environ if env is None else env
        engine = env.get("ENGINE", "gemini").strip().lower()
        if engine not in ENGINES:
            raise ValueError(f"ENGINE must be one of {ENGINES}, got {engine!r}")
        settings = cls(
            engine=engine,
            gemini_api_key=env.get("GEMINI_API_KEY", "").strip(),
            model=env.get("GEMINI_MODEL", "").strip() or DEFAULT_GEMINI_MODEL,
            voice=env.get("GEMINI_VOICE", "").strip(),
            echo_target_language=_parse_bool(env.get("ECHO_TARGET_LANGUAGE"), True),
        )
        if engine == "gemini":
            missing = [
                name
                for name, value in (
                    ("GEMINI_API_KEY", settings.gemini_api_key),
                    ("GEMINI_VOICE", settings.voice),
                )
                if not value
            ]
            if missing:
                raise MissingSettingsError(missing)
        return settings


def create_engine(
    settings: EngineSettings, *, echo_target_language: bool | None = None
) -> TranslationEngine:
    """Build a fresh engine. `echo_target_language` overrides the setting
    (the eval tool runs each clip with echo on and off)."""
    echo = (
        settings.echo_target_language
        if echo_target_language is None
        else echo_target_language
    )
    if settings.engine == "fake":
        from engines.fake import FakeEngine

        return FakeEngine()
    from engines.gemini_live import GeminiLiveEngine

    return GeminiLiveEngine(
        api_key=settings.gemini_api_key,
        model=settings.model,
        voice=settings.voice,
        echo_target_language=echo,
    )
