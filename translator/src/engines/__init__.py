"""Engine registry. ENGINE=<name> picks a module; nothing else names an engine.

To add a model: write engines/<module>.py with a TranslationEngine class and a
`factory_from_env(env) -> EngineFactory` function, add one line to REGISTRY,
and set ENGINE. See engines/README.md.
"""

from __future__ import annotations

import importlib
import os
from collections.abc import Mapping

from engines.base import (
    EngineEvent,
    EngineFactory,
    MissingSettingsError,
    TranslationEngine,
)

REGISTRY: dict[str, str] = {
    "gemini": "engines.gemini_live",
    "fake": "engines.fake",
}

__all__ = [
    "REGISTRY",
    "EngineEvent",
    "EngineFactory",
    "MissingSettingsError",
    "TranslationEngine",
    "load_engine_factory",
]


def load_engine_factory(env: Mapping[str, str] | None = None) -> EngineFactory:
    """Read ENGINE and that engine's own settings. Raises MissingSettingsError
    naming every missing variable, so the worker can refuse to start."""
    env = os.environ if env is None else env
    name = env.get("ENGINE", "gemini").strip().lower()
    if name not in REGISTRY:
        raise ValueError(f"ENGINE must be one of {sorted(REGISTRY)}, got {name!r}")
    module = importlib.import_module(REGISTRY[name])
    return module.factory_from_env(env)
