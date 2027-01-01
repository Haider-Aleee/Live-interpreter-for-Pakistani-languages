"""LiveKit Agents entrypoint: one translator per meeting room.

The room name is the meeting ID. The worker fetches the meeting's settings
(mode, glossary) from the web app's internal API, builds the engine
instruction, and starts the translation router. It never converses with
anyone: it only translates.
"""

from __future__ import annotations

import logging
import sys
import time

from dotenv import load_dotenv
from livekit.agents import (
    AgentServer,
    AutoSubscribe,
    JobContext,
    cli,
)

from api_client import InternalApi, MeetingNotFoundError
from config import load_worker_settings
from engines import MissingSettingsError
from glossary import build_instruction
from router import TranslationRouter
from transcript import SegmentRecorder

GLOSSARY_CACHE_S = 20.0

logger = logging.getLogger("translator.agent")

load_dotenv(".env.local")

server = AgentServer()

# Dispatch name. Must match TRANSLATOR_AGENT_NAME in src/lib/config.ts.
AGENT_NAME = "meeting-interpreter"


@server.rtc_session(agent_name=AGENT_NAME)
async def translator_entrypoint(ctx: JobContext) -> None:
    ctx.log_context_fields = {"room": ctx.room.name}
    settings = load_worker_settings()  # checked at startup too; see __main__
    api = InternalApi(base_url=settings.app_url, secret=settings.internal_api_secret)

    meeting_id = ctx.room.name
    try:
        meeting = await api.get_meeting(meeting_id)
    except MeetingNotFoundError:
        logger.warning("no meeting for room %s; not translating", meeting_id)
        return
    except Exception as exc:
        logger.error("could not load meeting settings: %s", type(exc).__name__)
        return
    if meeting.status != "open":
        logger.info("meeting %s has ended; not translating", meeting_id)
        return

    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)

    # The glossary is read when each session opens, so a host's edit reaches
    # sessions as they are replaced (cached briefly to spare the API).
    cache = {"at": time.monotonic(), "instruction": build_instruction(meeting.glossary)}

    async def instruction_provider() -> str:
        if time.monotonic() - cache["at"] > GLOSSARY_CACHE_S:
            try:
                latest = await api.get_meeting(meeting_id)
                cache["instruction"] = build_instruction(latest.glossary)
            except Exception as exc:
                logger.warning("glossary refresh failed: %s", type(exc).__name__)
            cache["at"] = time.monotonic()
        return cache["instruction"]

    # Finished lines go to the web app; text is dropped unless transcripts are saved.
    recorder = SegmentRecorder(
        api, meeting_id=meeting_id, save_text=meeting.save_transcript
    )
    recorder.start()

    router = TranslationRouter(
        ctx.room,
        factory=settings.engine_factory,
        instruction_provider=instruction_provider,
        on_segment=recorder.record,
    )
    router.start()

    async def shutdown() -> None:
        await router.aclose()
        await recorder.aclose()

    ctx.add_shutdown_callback(shutdown)
    logger.info(
        "translator ready: room=%s mode=%s engine=%s",
        meeting_id,
        meeting.mode,
        settings.engine_factory.label,
    )


if __name__ == "__main__":
    try:
        load_worker_settings()
    except (MissingSettingsError, ValueError) as exc:
        # Refuse to start, naming every missing variable (BUILD_PROMPT §5, §7).
        print(f"translator: {exc}. Set them in translator/.env.local.", file=sys.stderr)
        raise SystemExit(2) from exc
    cli.run_app(server)
