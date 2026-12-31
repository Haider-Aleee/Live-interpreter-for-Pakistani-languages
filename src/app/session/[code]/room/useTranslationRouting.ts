"use client";

import { useEffect } from "react";
import { useRoomContext } from "@livekit/components-react";
import {
  ParticipantKind,
  RoomEvent,
  type RemoteParticipant,
  type RemoteTrackPublication,
  Track,
} from "livekit-client";
import { PARTICIPANT_LANG_ATTR, TRANSLATION_TRACK_PREFIX } from "@/lib/config";

// Translator tracks are named tx:<speaker identity>:<target language>
// (translator/src/config.py translation_track_name).

function parseTranslationTrackName(
  name: string,
): { sourceIdentity: string; targetLang: string } | null {
  if (!name.startsWith(TRANSLATION_TRACK_PREFIX)) return null;
  const parts = name.slice(TRANSLATION_TRACK_PREFIX.length).split(":");
  if (parts.length < 2) return null;
  // Identity can theoretically contain ":"; treat the last segment as the
  // target language and join the rest back.
  const targetLang = parts.pop()!;
  const sourceIdentity = parts.join(":");
  if (!sourceIdentity || !targetLang) return null;
  return { sourceIdentity, targetLang };
}

/**
 * Subscribes to the right audio for the listener's language (online mode,
 * BUILD_PROMPT §6). Room-mode rules arrive in Phase 4.
 *
 *   - Speaker uses my language: original audio.
 *   - Speaker uses another language: the translated track only.
 *   - My own voice is never played (it is never a remote track).
 */
export function useTranslationRouting(myLang: string) {
  const room = useRoomContext();

  useEffect(() => {
    if (!room) return;

    const apply = () => {
      const remotes = Array.from(room.remoteParticipants.values());
      const peerLangs = new Map<string, string | undefined>();
      for (const p of remotes) {
        if (p.kind === ParticipantKind.AGENT) continue;
        peerLangs.set(p.identity, p.attributes?.[PARTICIPANT_LANG_ATTR]);
      }

      for (const p of remotes) {
        if (p.kind === ParticipantKind.AGENT) {
          applyAgentSubscriptions(p, myLang, peerLangs);
        } else {
          applyHumanSubscriptions(p, myLang);
        }
      }
    };

    apply();

    const handlers: Array<[Parameters<typeof room.on>[0], () => void]> = [
      [RoomEvent.ParticipantConnected, apply],
      [RoomEvent.ParticipantDisconnected, apply],
      [RoomEvent.ParticipantAttributesChanged, apply],
      [RoomEvent.TrackPublished, apply],
      [RoomEvent.TrackUnpublished, apply],
      [RoomEvent.LocalTrackPublished, apply],
    ];
    for (const [event, handler] of handlers) {
      room.on(event, handler);
    }
    return () => {
      for (const [event, handler] of handlers) {
        room.off(event, handler);
      }
    };
  }, [room, myLang]);
}

function applyHumanSubscriptions(p: RemoteParticipant, myLang: string) {
  const theirLang = p.attributes?.[PARTICIPANT_LANG_ATTR];
  const hearNative = theirLang === myLang;

  for (const pub of p.audioTrackPublications.values()) {
    if (pub.source !== Track.Source.Microphone) continue;
    setSubscribed(pub, hearNative);
  }
}

function applyAgentSubscriptions(
  agent: RemoteParticipant,
  myLang: string,
  peerLangs: Map<string, string | undefined>,
) {
  for (const pub of agent.audioTrackPublications.values()) {
    const parsed = parseTranslationTrackName(pub.trackName);
    if (!parsed) {
      // Not a translation track (e.g., agent state audio). Don't touch.
      continue;
    }

    const matchesMe = parsed.targetLang === myLang;
    const speakerLang = peerLangs.get(parsed.sourceIdentity);
    const speakerNotMyLang = speakerLang !== myLang;

    setSubscribed(pub, matchesMe && speakerNotMyLang);
  }
}

function setSubscribed(pub: RemoteTrackPublication, desired: boolean) {
  if (pub.isSubscribed !== desired) {
    pub.setSubscribed(desired);
  }
}
