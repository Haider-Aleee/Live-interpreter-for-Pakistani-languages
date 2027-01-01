"""Unit tests for the TranslationRouter's pure demand-computation logic.

These do not exercise LiveKit connectivity or Gemini sessions; they verify that
the router computes the correct (speaker, target_lang) set given fake room
state.
"""

from __future__ import annotations

import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest

# Make `src/` importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from config import PARTICIPANT_LANG_ATTR
from engines import load_engine_factory
from router import TranslationRouter


def _fake_participant(identity: str, lang: str | None, *, mic_muted: bool = False):
    p = MagicMock()
    p.identity = identity
    p.attributes = {PARTICIPANT_LANG_ATTR: lang} if lang else {}
    # one fake audio publication
    pub = MagicMock()
    pub.kind = _AUDIO_KIND
    pub.muted = mic_muted
    pub.track = MagicMock(name="track")
    p.track_publications = {"pub-sid": pub}
    return p


def _fake_room(participants):
    room = MagicMock()
    room.remote_participants = {p.identity: p for p in participants}
    return room


# Import the actual TrackKind enum value the router compares against.
from livekit import rtc  # noqa: E402

_AUDIO_KIND = rtc.TrackKind.KIND_AUDIO


def _router_with(participants):
    room = _fake_room(participants)

    async def no_instruction() -> str:
        return ""

    router = TranslationRouter(
        room=room,
        factory=load_engine_factory({"ENGINE": "fake"}),
        instruction_provider=no_instruction,
    )
    # Skip room.on() wiring; emulate the "tracks already subscribed" backfill.
    for p in participants:
        for pub in p.track_publications.values():
            if pub.kind == _AUDIO_KIND and pub.track:
                router._speaker_tracks[p.identity] = pub.track
    return router


def test_no_listeners_means_no_sessions():
    """An empty room needs no sessions."""
    router = _router_with([])
    assert router._compute_desired_sessions() == set()


def test_unsupported_or_missing_language_is_ignored():
    """Only ur, pa and en are translated; anyone else is neither speaker nor listener."""
    p1 = _fake_participant("p1", "fr")
    p2 = _fake_participant("p2", None)
    p3 = _fake_participant("p3", "ur")
    router = _router_with([p1, p2, p3])
    assert router._compute_desired_sessions() == set()


def test_same_language_pair_no_sessions():
    """Two Urdu speakers, no other languages: no translation needed."""
    p1 = _fake_participant("p1", "ur")
    p2 = _fake_participant("p2", "ur")
    router = _router_with([p1, p2])
    assert router._compute_desired_sessions() == set()


def test_two_different_languages_creates_pair():
    """English speaker + Urdu speaker: 2 sessions (one each direction)."""
    p1 = _fake_participant("p1", "en")
    p2 = _fake_participant("p2", "ur")
    router = _router_with([p1, p2])
    assert router._compute_desired_sessions() == {
        ("p1", "ur"),
        ("p2", "en"),
    }


def test_four_participants_share_sessions_per_target_language():
    """P1=en, P2=pa, P3=ur, P4=ur. P3 and P4 hear each other directly, and
    share one session per (speaker, target) pair."""
    p1 = _fake_participant("p1", "en")
    p2 = _fake_participant("p2", "pa")
    p3 = _fake_participant("p3", "ur")
    p4 = _fake_participant("p4", "ur")
    router = _router_with([p1, p2, p3, p4])
    expected = {
        ("p1", "pa"),
        ("p1", "ur"),
        ("p2", "en"),
        ("p2", "ur"),
        ("p3", "en"),
        ("p3", "pa"),
        ("p4", "en"),
        ("p4", "pa"),
    }
    assert router._compute_desired_sessions() == expected


def test_muted_speaker_does_not_produce_outgoing_sessions():
    """A speaker with muted mic isn't translated FROM, but their language still
    counts as listener demand."""
    p1 = _fake_participant("p1", "en", mic_muted=True)
    p2 = _fake_participant("p2", "ur")
    router = _router_with([p1, p2])
    # p1 muted -> no ("p1", *) session. p2 unmuted -> ("p2", "en") to serve p1.
    assert router._compute_desired_sessions() == {("p2", "en")}


def test_all_speakers_muted_no_sessions():
    """Demand exists but nobody is speaking -> nothing to translate."""
    p1 = _fake_participant("p1", "en", mic_muted=True)
    p2 = _fake_participant("p2", "ur", mic_muted=True)
    router = _router_with([p1, p2])
    assert router._compute_desired_sessions() == set()


@pytest.mark.parametrize(
    "speaker_lang,listener_lang,expected_session",
    [
        ("en", "ur", True),
        ("ur", "pa", True),
        ("ur", "ur", False),
    ],
)
def test_single_pair(speaker_lang, listener_lang, expected_session):
    speaker = _fake_participant("speaker", speaker_lang)
    listener = _fake_participant("listener", listener_lang, mic_muted=True)
    router = _router_with([speaker, listener])
    sessions = router._compute_desired_sessions()
    if expected_session:
        assert ("speaker", listener_lang) in sessions
    else:
        assert sessions == set()


def test_session_without_listeners_closes_at_once_but_muted_speaker_waits():
    speaker = _fake_participant("p1", "ur")
    listener = _fake_participant("p2", "en", mic_muted=True)
    router = _router_with([speaker, listener])
    # p2 still listens in English: a muted p1 would get the grace period.
    assert router._teardown_is_immediate(("p1", "en")) is False
    # Nobody listens in Punjabi: close at once.
    assert router._teardown_is_immediate(("p1", "pa")) is True
