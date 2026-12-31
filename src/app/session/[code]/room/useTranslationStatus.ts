"use client";

import { useEffect, useState } from "react";
import { useRoomContext } from "@livekit/components-react";
import { ParticipantKind, RoomEvent } from "livekit-client";
import { AGENT_STATUS_ATTR_PREFIX } from "@/lib/config";

export type PairStatus = "active" | "reconnecting" | "paused" | "unavailable";

/**
 * The translator publishes one attribute per (speaker, language) pair:
 * tx_status:<speaker>:<lang>. Returns the worst status among pairs into `lang`.
 */
export function useTranslationStatus(lang: string): PairStatus | null {
  const room = useRoomContext();
  const [status, setStatus] = useState<PairStatus | null>(null);

  useEffect(() => {
    const order: PairStatus[] = ["active", "reconnecting", "paused", "unavailable"];
    const read = () => {
      let worst: PairStatus | null = null;
      for (const p of room.remoteParticipants.values()) {
        if (p.kind !== ParticipantKind.AGENT) continue;
        for (const [key, value] of Object.entries(p.attributes ?? {})) {
          if (!key.startsWith(AGENT_STATUS_ATTR_PREFIX) || !key.endsWith(`:${lang}`)) continue;
          const v = value as PairStatus;
          if (order.includes(v) && (worst === null || order.indexOf(v) > order.indexOf(worst))) {
            worst = v;
          }
        }
      }
      setStatus(worst);
    };
    read();
    room.on(RoomEvent.ParticipantAttributesChanged, read);
    room.on(RoomEvent.ParticipantConnected, read);
    room.on(RoomEvent.ParticipantDisconnected, read);
    return () => {
      room.off(RoomEvent.ParticipantAttributesChanged, read);
      room.off(RoomEvent.ParticipantConnected, read);
      room.off(RoomEvent.ParticipantDisconnected, read);
    };
  }, [room, lang]);

  return status;
}
