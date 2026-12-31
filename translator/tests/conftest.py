"""Test-wide safety settings.

Tests always use the fake engine and never see a real Gemini key, so they need
no credentials and cost nothing (BUILD_PROMPT §2.4).
"""

import os

os.environ["ENGINE"] = "fake"
os.environ.pop("GEMINI_API_KEY", None)
