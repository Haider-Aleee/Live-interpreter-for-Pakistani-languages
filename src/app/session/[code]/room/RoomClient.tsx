"use client";

import { useState } from "react";
import { LiveKitRoom, RoomAudioRenderer, StartAudio } from "@livekit/components-react";
import { DisconnectReason, type Room } from "livekit-client";
import "@livekit/components-styles";
import InCall from "./InCall";

export interface RoomSession {
  room: Room;
  token: string;
  serverUrl: string;
  meetingTitle: string;
  mode: "online" | "room";
  isTranscriptSaved: boolean;
  inviteUrl: string;
  lang: string;
}

type Ended = { title: string; message: string; canRejoin: boolean };

function endedMessage(reason?: DisconnectReason): Ended | null {
  switch (reason) {
    case DisconnectReason.CLIENT_INITIATED:
      return null;
    case DisconnectReason.ROOM_DELETED:
      return { title: "Meeting ended", message: "The host has ended this meeting.", canRejoin: false };
    case DisconnectReason.PARTICIPANT_REMOVED:
      return { title: "You were removed", message: "You are no longer in this meeting.", canRejoin: false };
    case DisconnectReason.DUPLICATE_IDENTITY:
      return {
        title: "Joined elsewhere",
        message: "You joined this meeting from another tab or device.",
        canRejoin: true,
      };
    default:
      return {
        title: "Connection lost",
        message: "We lost the connection to the meeting. Check your internet and rejoin.",
        canRejoin: true,
      };
  }
}

export default function RoomClient({
  session,
  onLeave,
  onRejoin,
}: {
  session: RoomSession;
  onLeave: () => void;
  onRejoin: () => void;
}) {
  const [ended, setEnded] = useState<Ended | null>(null);

  if (ended) {
    return (
      <div className="page">
        <div className="container" style={{ textAlign: "center" }} role="alert">
          <h1 className="display display-md" style={{ marginBottom: 16 }}>
            {ended.title}
          </h1>
          <p className="body" style={{ marginBottom: 24 }}>
            {ended.message}
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            {ended.canRejoin && (
              <button className="btn btn-dark" onClick={onRejoin}>
                Rejoin
              </button>
            )}
            <button className="btn btn-outline" onClick={onLeave}>
              Back to start
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <LiveKitRoom
      room={session.room}
      token={session.token}
      serverUrl={session.serverUrl}
      connect
      // Microphones start muted; cameras are off.
      audio={false}
      video={false}
      onDisconnected={(reason) => {
        const e = endedMessage(reason);
        if (e) setEnded(e);
        else onLeave();
      }}
      onError={() =>
        setEnded({
          title: "Could not connect",
          message: "We could not reach the meeting. Check your internet and try again.",
          canRejoin: true,
        })
      }
      data-lk-theme="default"
      style={{ height: "100dvh", background: "var(--bg)" }}
    >
      <InCall session={session} onLeave={onLeave} />
      <RoomAudioRenderer />
      {/* Audio was started from the Join tap; this only appears if the browser still blocked it. */}
      <StartAudio label="Tap to turn on meeting sound" className="btn btn-dark start-audio" />
    </LiveKitRoom>
  );
}
