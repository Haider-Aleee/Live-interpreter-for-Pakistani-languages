"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocalParticipant, useRemoteParticipants, useRoomContext } from "@livekit/components-react";
import { ConnectionState, ParticipantKind, RoomEvent } from "livekit-client";
import { PARTICIPANT_LANG_ATTR } from "@/lib/config";
import { getLanguage } from "@/lib/languages";
import CaptionsSidebar from "./CaptionsSidebar";
import ControlBar from "./ControlBar";
import LanguagePill from "./LanguagePill";
import type { RoomSession } from "./RoomClient";
import SelfView from "./SelfView";
import { useTranslationRouting } from "./useTranslationRouting";
import { useTranslationStatus } from "./useTranslationStatus";
import { useWakeLock } from "./useWakeLock";
import VideoGrid from "./VideoGrid";

export default function InCall({ session, onLeave }: { session: RoomSession; onLeave: () => void }) {
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const remotes = useRemoteParticipants();
  const [lang, setLang] = useState(session.lang);
  const [captionsOpen, setCaptionsOpen] = useState(true);
  useWakeLock();

  // The token sets the starting language; a change here updates our own
  // attribute (the token only allows changing our own attributes).
  useEffect(() => {
    if (!localParticipant || !room) return;
    const apply = () => {
      if (room.state !== ConnectionState.Connected) return;
      if (localParticipant.attributes?.[PARTICIPANT_LANG_ATTR] === lang) return;
      void localParticipant.setAttributes({ [PARTICIPANT_LANG_ATTR]: lang });
    };
    apply();
    room.on(RoomEvent.Connected, apply);
    return () => {
      room.off(RoomEvent.Connected, apply);
    };
  }, [room, localParticipant, lang]);

  useTranslationRouting(lang);
  const status = useTranslationStatus(lang);

  const people = useMemo(() => remotes.filter((p) => p.kind !== ParticipantKind.AGENT), [remotes]);
  const langInfo = getLanguage(lang);

  return (
    <div className={`room-shell${captionsOpen ? " room-shell--captions-open" : ""}`}>
      <div className="room">
        <header className="room-chrome">
          <div className="chrome-meta">
            <span className="chrome-title">{session.meetingTitle}</span>
            <span className="divider" aria-hidden>
              ·
            </span>
            <span>
              {people.length + 1} {people.length === 0 ? "person" : "people"}
            </span>
            <span className="divider" aria-hidden>
              ·
            </span>
            <span>
              Hearing in <strong style={{ color: "var(--fg)", fontWeight: 500 }}>{langInfo?.name ?? lang}</strong>
            </span>
          </div>
          <LanguagePill value={lang} onChange={setLang} />
        </header>

        {(status === "paused" || status === "reconnecting" || status === "unavailable") && (
          <div className="banner banner--warning" role="status">
            {status === "unavailable"
              ? "Translation is not available right now."
              : "Translation paused, reconnecting…"}
          </div>
        )}

        <main className="room-stage">
          {people.length === 0 ? (
            <EmptyStage inviteUrl={session.inviteUrl} />
          ) : session.mode === "online" ? (
            <VideoGrid participants={people} myLang={lang} />
          ) : (
            <div className="empty-stage">
              <p className="body">Everyone is in the same room. Captions are on the right.</p>
            </div>
          )}
          {session.mode === "online" && <SelfView />}
        </main>

        <ControlBar
          onLeave={onLeave}
          inviteUrl={session.inviteUrl}
          captionsOpen={captionsOpen}
          onToggleCaptions={() => setCaptionsOpen((v) => !v)}
          allowCamera={session.mode === "online"}
        />
      </div>

      <CaptionsSidebar
        open={captionsOpen}
        onClose={() => setCaptionsOpen(false)}
        myLang={lang}
        allowCorrection={session.isTranscriptSaved}
      />
    </div>
  );
}

function EmptyStage({ inviteUrl }: { inviteUrl: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard refused; the link is visible and selectable.
    }
  }

  return (
    <div className="empty-stage enter">
      <span className="empty-stage-eyebrow">Only you so far</span>
      <h2 className="display display-lg" style={{ marginBottom: 12 }}>
        Waiting for others
      </h2>
      <p className="body">Share this link. Translation starts when someone joins with a different language.</p>
      <div className="invite-card">
        <div className="invite-card-url">{inviteUrl}</div>
        <button className="invite-card-btn" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
