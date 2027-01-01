"use client";

import { useId, useState } from "react";

const REASONS = [
  { value: "meaning", label: "Wrong meaning" },
  { value: "missing", label: "Something missing" },
  { value: "name", label: "Name or number wrong" },
  { value: "audio", label: "Sound problem" },
] as const;

type State = "closed" | "open" | "sending" | "sent" | "error";

/**
 * "That was wrong" on one caption line. A line can be flagged before the worker
 * has saved it, so a "not saved yet" answer is retried a few times.
 */
export default function FlagButton({ segmentId, allowCorrection }: { segmentId: string; allowCorrection: boolean }) {
  const id = useId();
  const [state, setState] = useState<State>("closed");
  const [reason, setReason] = useState<string>("meaning");
  const [correction, setCorrection] = useState("");

  async function send() {
    setState("sending");
    for (let attempt = 0; attempt < 4; attempt++) {
      const res = await fetch("/api/flags", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          segmentId,
          reason,
          ...(allowCorrection && correction.trim() ? { correction } : {}),
        }),
      }).catch(() => null);
      if (res?.ok) {
        setState("sent");
        return;
      }
      if (res?.status !== 404) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    setState("error");
  }

  if (state === "sent") {
    return (
      <p className="flag-done" role="status">
        Thanks, noted.
      </p>
    );
  }

  if (state === "closed") {
    return (
      <button type="button" className="flag-button" onClick={() => setState("open")} aria-expanded={false}>
        That was wrong
      </button>
    );
  }

  return (
    <fieldset className="flag-panel">
      <legend className="sr-only">What was wrong?</legend>
      <div className="flag-reasons">
        {REASONS.map((r) => (
          <label key={r.value} className="check">
            <input
              type="radio"
              name={`${id}-reason`}
              value={r.value}
              checked={reason === r.value}
              onChange={() => setReason(r.value)}
            />
            <span>{r.label}</span>
          </label>
        ))}
      </div>
      {allowCorrection && (
        <label className="field" htmlFor={`${id}-fix`}>
          <span className="label">What was said (optional)</span>
          <textarea
            id={`${id}-fix`}
            className="text-field"
            rows={2}
            maxLength={500}
            dir="auto"
            value={correction}
            onChange={(e) => setCorrection(e.target.value)}
          />
        </label>
      )}
      {state === "error" && (
        <p className="form-error" role="alert">
          Could not send. Try again.
        </p>
      )}
      <div className="row-gap">
        <button type="button" className="btn btn-dark btn-small" onClick={send} disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send"}
        </button>
        <button type="button" className="btn-ghost" onClick={() => setState("closed")}>
          Cancel
        </button>
      </div>
    </fieldset>
  );
}
