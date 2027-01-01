"use client";

import { useMemo, useState } from "react";
import type { TranscriptLine } from "@/lib/data/types";
import { getLanguage, type LangCode } from "@/lib/languages";

const FLAG_LABELS: Record<string, string> = {
  meaning: "Wrong meaning",
  missing: "Something missing",
  name: "Name or number wrong",
  audio: "Sound problem",
};

function Text({ lang, text }: { lang: LangCode; text: string | null }) {
  const l = getLanguage(lang);
  if (!text) return <span className="muted">—</span>;
  return (
    <p dir={l?.dir} lang={l?.htmlLang} className={l?.dir === "rtl" ? "captions-rtl" : undefined}>
      {text}
    </p>
  );
}

export default function TranscriptView({
  meetingId,
  lines,
  isTranscriptSaved,
}: {
  meetingId: string;
  lines: TranscriptLine[];
  isTranscriptSaved: boolean;
}) {
  const [target, setTarget] = useState<"all" | LangCode>("all");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const targets = useMemo(() => [...new Set(lines.map((l) => l.targetLang))], [lines]);
  const shown = lines.filter(
    (l) => (target === "all" || l.targetLang === target) && (!flaggedOnly || l.flags.length > 0),
  );
  const flaggedCount = lines.filter((l) => l.flags.length > 0).length;

  return (
    <section className="section" aria-labelledby="transcript-heading">
      <div className="row-between" style={{ marginBottom: 12 }}>
        <h2 id="transcript-heading" className="display display-md">
          Transcript
        </h2>
        {lines.length > 0 && (
          <a className="btn btn-outline btn-small" href={`/api/meetings/${meetingId}/export`} download>
            Download CSV
          </a>
        )}
      </div>

      {!isTranscriptSaved && (
        <p className="notice" style={{ marginBottom: 12 }}>
          Transcript saving is off for this meeting, so no text is stored. You can still see which lines
          listeners flagged.
        </p>
      )}
      <p className="body-sm" style={{ marginBottom: 12 }}>
        {lines.length} lines · {flaggedCount} flagged
      </p>

      {lines.length > 0 && (
        <div className="row-gap" style={{ flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}>
          <label className="field" style={{ flexDirection: "row", alignItems: "center" }}>
            <span className="label">Translated into</span>
            <select
              className="select-field"
              style={{ width: "auto" }}
              value={target}
              onChange={(e) => setTarget(e.target.value as "all" | LangCode)}
            >
              <option value="all">All languages</option>
              {targets.map((t) => (
                <option key={t} value={t}>
                  {getLanguage(t)?.name ?? t}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} />
            <span>Flagged only</span>
          </label>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="body">{lines.length === 0 ? "Nothing yet. Lines appear as people speak." : "No lines match."}</p>
      ) : (
        <ol className="transcript">
          {shown.map((l) => (
            <li key={l.id} className={`transcript-line${l.flags.length ? " transcript-line--flagged" : ""}`}>
              <div className="transcript-meta">
                <span>{new Date(l.spokenAt).toLocaleTimeString("en-GB")}</span>
                <span>{l.speakerName ?? "Unknown speaker"}</span>
                <span>
                  {getLanguage(l.sourceLang)?.name} → {getLanguage(l.targetLang)?.name}
                </span>
                {l.firstAudioMs !== null && <span>{(l.firstAudioMs / 1000).toFixed(1)} s delay</span>}
              </div>
              <div className="transcript-pair">
                <Text lang={l.sourceLang} text={l.sourceText} />
                <Text lang={l.targetLang} text={l.targetText} />
              </div>
              {l.flags.length > 0 && (
                <ul className="transcript-flags">
                  {l.flags.map((f, i) => (
                    <li key={i}>
                      <strong>Flagged:</strong> {FLAG_LABELS[f.reason] ?? f.reason}
                      {f.correction && (
                        <>
                          {" "}
                          · <span dir="auto">“{f.correction}”</span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
