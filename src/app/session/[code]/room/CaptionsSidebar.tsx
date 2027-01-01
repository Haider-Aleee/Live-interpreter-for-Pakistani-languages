"use client";

import { useEffect, useMemo, useRef } from "react";
import { useRemoteParticipants, useTextStream } from "@livekit/components-react";
import { CAPTION_TOPIC } from "@/lib/config";
import { containsGurmukhi, getLanguage } from "@/lib/languages";
import FlagButton from "./FlagButton";

interface Line {
  id: string;
  speaker: string;
  text: string;
  final: boolean;
}

/**
 * Live captions in the listener's language. The translator sends each piece
 * with a segment id; pieces with the same id form one line, and an "end" piece
 * closes it. Urdu and Punjabi lines are right-to-left with a Nastaliq font.
 * Gurmukhi captions are hidden (most Pakistani readers cannot read the script);
 * the audio still plays.
 */
export default function CaptionsSidebar({
  open,
  onClose,
  myLang,
  allowCorrection,
}: {
  open: boolean;
  onClose: () => void;
  myLang: string;
  allowCorrection: boolean;
}) {
  const { textStreams } = useTextStream(CAPTION_TOPIC);
  const remotes = useRemoteParticipants();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const lang = getLanguage(myLang);

  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of remotes) map.set(p.identity, p.name || "Someone");
    return map;
  }, [remotes]);

  const lines = useMemo(() => {
    const byId = new Map<string, Line>();
    const order: string[] = [];
    const sorted = [...textStreams].sort((a, b) => a.streamInfo.timestamp - b.streamInfo.timestamp);
    for (const s of sorted) {
      const a = s.streamInfo.attributes ?? {};
      if (a.target_lang !== myLang || !a.segment_id) continue;
      if (a.kind !== "target" && a.kind !== "end") continue;
      let line = byId.get(a.segment_id);
      if (!line) {
        line = { id: a.segment_id, speaker: a.source_identity ?? "", text: "", final: false };
        byId.set(a.segment_id, line);
        order.push(a.segment_id);
      }
      if (a.kind === "end") line.final = true;
      else line.text += s.text;
    }
    return order
      .map((id) => byId.get(id)!)
      .filter((l) => l.text.trim())
      .slice(-200);
  }, [textStreams, myLang]);

  useEffect(() => {
    if (!open || !bodyRef.current) return;
    bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [lines, open]);

  return (
    <aside className={`captions${open ? " open" : ""}`} aria-hidden={!open} aria-label="Captions">
      <div className="captions-inner">
        <div className="captions-header">
          <span>Captions{lang ? ` · ${lang.name}` : ""}</span>
          <button className="captions-close" onClick={onClose} aria-label="Close captions">
            Close
          </button>
        </div>
        <div ref={bodyRef} className="captions-body" role="log" aria-live="polite" aria-relevant="additions">
          {lines.length === 0 ? (
            <div className="captions-empty">Captions will appear here when people speak.</div>
          ) : (
            lines.map((line) => {
              const hidden = containsGurmukhi(line.text);
              return (
                <div className="captions-entry" key={line.id}>
                  <div className="captions-speaker">
                    <span className="captions-speaker-name">{names.get(line.speaker) ?? "Someone"}</span>
                    {!line.final && <span className="captions-speaker-lang">speaking…</span>}
                  </div>
                  {hidden ? (
                    <p className="captions-text captions-hidden">
                      Caption not shown (Gurmukhi script). The audio still plays.
                    </p>
                  ) : (
                    <p
                      className={`captions-text${lang?.dir === "rtl" ? " captions-rtl" : ""}`}
                      dir={lang?.dir ?? "auto"}
                      lang={lang?.htmlLang}
                    >
                      {line.text.trim()}
                    </p>
                  )}
                  <FlagButton segmentId={line.id} allowCorrection={allowCorrection} />
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
