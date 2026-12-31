import pytest

from config import load_worker_settings
from engines import MissingSettingsError

BASE = {
    "LIVEKIT_URL": "wss://x",
    "LIVEKIT_API_KEY": "k",
    "LIVEKIT_API_SECRET": "s",
    "INTERNAL_API_SECRET": "i",
    "APP_URL": "http://localhost:3000",
    "ENGINE": "fake",
}


def test_all_set():
    s = load_worker_settings(BASE)
    assert s.app_url == "http://localhost:3000"
    assert s.engine_factory.label == "fake"


def test_every_missing_variable_is_named_including_engine_ones():
    env = {"ENGINE": "gemini"}
    with pytest.raises(MissingSettingsError) as err:
        load_worker_settings(env)
    assert err.value.missing == [
        "LIVEKIT_URL",
        "LIVEKIT_API_KEY",
        "LIVEKIT_API_SECRET",
        "INTERNAL_API_SECRET",
        "APP_URL",
        "GEMINI_API_KEY",
        "GEMINI_VOICE",
    ]


def test_gemini_without_voice_is_refused():
    env = {**BASE, "ENGINE": "gemini", "GEMINI_API_KEY": "g"}
    with pytest.raises(MissingSettingsError) as err:
        load_worker_settings(env)
    assert err.value.missing == ["GEMINI_VOICE"]
