"use client";

import { useState } from "react";
import type { GlossaryTerm } from "@/lib/data/types";

interface Row extends GlossaryTerm {
  key: number;
}

/** Edit the glossary during a meeting; it reaches each translation session as it is replaced. */
export default function GlossaryEditor({ meetingId, initial }: { meetingId: string; initial: GlossaryTerm[] }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map((t, i) => ({ ...t, key: i })));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  function update(key: number, field: "source" | "target", value: string) {
    setState("idle");
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  }

  async function save() {
    setState("saving");
    const glossary = rows
      .map((r) => ({ source: r.source.trim(), target: r.target.trim() }))
      .filter((t) => t.source && t.target);
    const res = await fetch(`/api/meetings/${meetingId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ glossary }),
    }).catch(() => null);
    setState(res?.ok ? "saved" : "error");
  }

  return (
    <section className="section" aria-labelledby="glossary-heading">
      <h2 id="glossary-heading" className="display display-md" style={{ marginBottom: 8 }}>
        Glossary
      </h2>
      <p className="body-sm" style={{ marginBottom: 12 }}>
        Changes apply to translation sessions as they restart, not instantly.
      </p>
      <div className="form-stack">
        {rows.map((r, i) => (
          <div className="glossary-row" key={r.key}>
            <input
              className="text-field"
              aria-label={`Term ${i + 1}`}
              dir="auto"
              maxLength={80}
              value={r.source}
              onChange={(e) => update(r.key, "source", e.target.value)}
            />
            <span aria-hidden>=</span>
            <input
              className="text-field"
              aria-label={`Translation ${i + 1}`}
              dir="auto"
              maxLength={80}
              value={r.target}
              onChange={(e) => update(r.key, "target", e.target.value)}
            />
            <button
              type="button"
              className="btn-ghost"
              aria-label={`Remove term ${i + 1}`}
              onClick={() => {
                setState("idle");
                setRows((rs) => rs.filter((x) => x.key !== r.key));
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <div className="row-gap">
          {rows.length < 50 && (
            <button
              type="button"
              className="btn btn-outline btn-small"
              onClick={() => setRows((rs) => [...rs, { key: Date.now(), source: "", target: "" }])}
            >
              Add term
            </button>
          )}
          <button type="button" className="btn btn-dark btn-small" onClick={save} disabled={state === "saving"}>
            {state === "saving" ? "Saving…" : "Save glossary"}
          </button>
        </div>
        <p role="status" className="body-sm">
          {state === "saved" ? "Saved." : state === "error" ? "Could not save. Try again." : ""}
        </p>
      </div>
    </section>
  );
}
