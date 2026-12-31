"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";

interface Term {
  key: number;
  source: string;
  target: string;
}

const MAX_TERMS = 50;

export default function NewMeetingForm() {
  const router = useRouter();
  const ids = { title: useId(), transcript: useId() };
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"online" | "room">("room");
  const [isTranscriptSaved, setTranscript] = useState(false);
  const [terms, setTerms] = useState<Term[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function updateTerm(key: number, field: "source" | "target", value: string) {
    setTerms((ts) => ts.map((t) => (t.key === key ? { ...t, [field]: value } : t)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const glossary = terms
      .map((t) => ({ source: t.source.trim(), target: t.target.trim() }))
      .filter((t) => t.source && t.target);
    try {
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, mode, isTranscriptSaved, glossary }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body?.error?.message ?? "Could not create the meeting.");
        setBusy(false);
        return;
      }
      router.push(`/host/${body.meeting.id}`);
    } catch {
      setError("Could not reach the server. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="page page-top">
      <form className="container" onSubmit={submit}>
        <h1 className="display display-lg" style={{ marginBottom: 24 }}>
          New meeting
        </h1>
        <div className="form-stack">
          <div className="field">
            <label className="label" htmlFor={ids.title}>
              Title
            </label>
            <input
              id={ids.title}
              className="text-field"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              required
            />
          </div>

          <fieldset className="field">
            <legend className="label">Where are people?</legend>
            <div className="choice-group">
              <label className="choice">
                <input type="radio" name="mode" checked={mode === "room"} onChange={() => setMode("room")} />
                <span>
                  <strong>Same room</strong>
                  <br />
                  Everyone has a phone and earphones; one person speaks at a time.
                </span>
              </label>
              <label className="choice">
                <input type="radio" name="mode" checked={mode === "online"} onChange={() => setMode("online")} />
                <span>
                  <strong>Online</strong>
                  <br />
                  People join from different places.
                </span>
              </label>
            </div>
          </fieldset>

          <fieldset className="field">
            <legend className="label">Glossary (optional)</legend>
            <p className="body-sm">Names and terms to translate a fixed way, e.g. محکمہ تعلیم = Education Department.</p>
            {terms.map((t, i) => (
              <div className="glossary-row" key={t.key}>
                <input
                  className="text-field"
                  aria-label={`Term ${i + 1}`}
                  placeholder="Term"
                  dir="auto"
                  value={t.source}
                  maxLength={80}
                  onChange={(e) => updateTerm(t.key, "source", e.target.value)}
                />
                <span aria-hidden>=</span>
                <input
                  className="text-field"
                  aria-label={`Translation ${i + 1}`}
                  placeholder="Translation"
                  dir="auto"
                  value={t.target}
                  maxLength={80}
                  onChange={(e) => updateTerm(t.key, "target", e.target.value)}
                />
                <button
                  type="button"
                  className="btn-ghost"
                  aria-label={`Remove term ${i + 1}`}
                  onClick={() => setTerms((ts) => ts.filter((x) => x.key !== t.key))}
                >
                  Remove
                </button>
              </div>
            ))}
            {terms.length < MAX_TERMS && (
              <button
                type="button"
                className="btn btn-outline btn-small"
                onClick={() => setTerms((ts) => [...ts, { key: Date.now() + ts.length, source: "", target: "" }])}
              >
                Add term
              </button>
            )}
          </fieldset>

          <label className="check switch" htmlFor={ids.transcript}>
            <input
              id={ids.transcript}
              type="checkbox"
              role="switch"
              checked={isTranscriptSaved}
              onChange={(e) => setTranscript(e.target.checked)}
            />
            <span>
              <strong>Save transcript</strong>
              <br />
              Off: nothing people say is stored. On: you can download the text afterwards. Participants are told
              before they join.
            </span>
          </label>
        </div>

        {error && (
          <p className="form-error" role="alert" style={{ marginTop: 16 }}>
            {error}
          </p>
        )}
        <button className="btn btn-dark btn-block" disabled={!title.trim() || busy} style={{ marginTop: 24 }}>
          {busy ? "Creating…" : "Create meeting"}
        </button>
      </form>
    </div>
  );
}
