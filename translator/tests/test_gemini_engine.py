"""Gemini engine tests that need no network: settings, setup config, message mapping."""

import base64

import pytest
from google.genai import types

from engines import EngineSettings, MissingSettingsError, create_engine
from engines.fake import FakeEngine
from engines.gemini_live import GeminiLiveEngine, map_message


def gemini(**kw):
    args = {
        "api_key": "k",
        "model": "gemini-4-live-translate",
        "voice": "Kore",
        "echo_target_language": True,
    }
    args.update(kw)
    return GeminiLiveEngine(**args)


@pytest.mark.parametrize("voice", ["", "   "])
def test_refuses_to_start_without_a_preset_voice(voice):
    with pytest.raises(ValueError, match="GEMINI_VOICE"):
        gemini(voice=voice)


def test_setup_config_sets_voice_echo_transcripts_and_instruction():
    cfg = gemini(echo_target_language=False).build_config("ur", "Interpret...")
    assert cfg.response_modalities == [types.Modality.AUDIO]
    assert cfg.translation_config.target_language_code == "ur"
    assert cfg.translation_config.echo_target_language is False
    voice = cfg.speech_config.voice_config.prebuilt_voice_config.voice_name
    assert voice == "Kore"
    assert cfg.input_audio_transcription is not None
    assert cfg.output_audio_transcription is not None
    assert cfg.system_instruction.parts[0].text == "Interpret..."


def test_map_message_audio_texts_and_turn_end():
    pcm = b"\x01\x02" * 10
    msg = types.LiveServerMessage(
        server_content=types.LiveServerContent(
            model_turn=types.Content(
                parts=[
                    types.Part(inline_data=types.Blob(data=pcm, mime_type="audio/pcm"))
                ]
            ),
            input_transcription=types.Transcription(text="ہیلو"),
            output_transcription=types.Transcription(text="Hello"),
            turn_complete=True,
        )
    )
    events = map_message(msg)
    assert [e.kind for e in events] == [
        "source_text",
        "audio",
        "target_text",
        "segment_end",
    ]
    assert events[1].audio == pcm
    assert events[0].text == "ہیلو"
    assert events[2].text == "Hello"


def test_map_message_accepts_base64_string_audio():
    pcm = b"\x05\x06" * 4
    msg = types.LiveServerMessage.model_validate(
        {
            "server_content": {
                "model_turn": {
                    "parts": [{"inline_data": {"data": base64.b64encode(pcm).decode()}}]
                }
            }
        }
    )
    assert map_message(msg)[0].audio == pcm


def test_map_message_ignores_setup_and_empty_messages():
    assert map_message(types.LiveServerMessage(setup_complete={})) == []
    assert map_message(types.LiveServerMessage()) == []


def test_settings_name_every_missing_variable():
    with pytest.raises(MissingSettingsError) as err:
        EngineSettings.from_env({"ENGINE": "gemini"})
    assert err.value.missing == ["GEMINI_API_KEY", "GEMINI_VOICE"]


def test_settings_defaults():
    s = EngineSettings.from_env(
        {"ENGINE": "gemini", "GEMINI_API_KEY": "k", "GEMINI_VOICE": "Kore"}
    )
    assert s.model == "gemini-4-live-translate"
    assert s.echo_target_language is True


@pytest.mark.parametrize(
    "raw,expected", [("false", False), ("0", False), ("TRUE", True)]
)
def test_echo_setting_parsing(raw, expected):
    s = EngineSettings.from_env({"ENGINE": "fake", "ECHO_TARGET_LANGUAGE": raw})
    assert s.echo_target_language is expected


def test_unknown_engine_is_rejected():
    with pytest.raises(ValueError, match="ENGINE"):
        EngineSettings.from_env({"ENGINE": "other"})


def test_create_engine():
    assert isinstance(
        create_engine(EngineSettings.from_env({"ENGINE": "fake"})), FakeEngine
    )
    s = EngineSettings.from_env(
        {"ENGINE": "gemini", "GEMINI_API_KEY": "k", "GEMINI_VOICE": "Kore"}
    )
    engine = create_engine(s, echo_target_language=False)
    assert isinstance(engine, GeminiLiveEngine)
    assert (
        engine.build_config("en", "").translation_config.echo_target_language is False
    )
