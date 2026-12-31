"""Test-wide safety settings.

Tests always use the fake engine and never see a real Gemini key, so they need
no credentials and cost nothing (BUILD_PROMPT §2.4).
"""

import os
import sys
from pathlib import Path

os.environ["ENGINE"] = "fake"
os.environ.pop("GEMINI_API_KEY", None)

_ROOT = Path(__file__).resolve().parents[2]
for _p in (_ROOT / "translator" / "src", _ROOT / "evals"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))
