"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

interface Props {
  meeting: {
    id: string;
    title: string;
    mode: "online" | "room";
    joinCode: string;
    isTranscriptSaved: boolean;
    isOpen: boolean;
    glossaryCount: number;
  };
  link: string;
  qrSvg: string;
}

export default function ShareView({ meeting, link, qrSvg }: Props) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy. Select the link and copy it yourself.");
    }
  }

  async function call(method: "PATCH" | "DELETE", body?: unknown) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/meetings/${meeting.id}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setError("That did not work. Try again.");
      return false;
    }
    return true;
  }

  return (
    <div className="page page-top">
      <div className="container">
        <p className="label">
          {meeting.mode === "room" ? "In-room meeting" : "Online meeting"} ·{" "}
          {meeting.isTranscriptSaved ? "Transcript saved" : "No transcript"}
          {meeting.glossaryCount ? ` · ${meeting.glossaryCount} glossary terms` : ""}
        </p>
        <h1 className="display display-lg" style={{ margin: "8px 0 24px" }}>
          {meeting.title}
        </h1>

        {meeting.isOpen ? (
          <>
            <div className="qr-wrap qr-large" role="img" aria-label="QR code for the meeting link">
              <div dangerouslySetInnerHTML={{ __html: qrSvg }} />
            </div>
            <p className="body-sm" style={{ margin: "12px 0 4px" }}>
              Scan with a phone camera, or share the link:
            </p>
            <div className="invite-card" style={{ marginTop: 8 }}>
              <div className="invite-card-url" data-testid="join-link">
                {link}
              </div>
              <button className="invite-card-btn" onClick={copy}>
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            <p className="mono" style={{ marginTop: 8 }}>
              Code: {meeting.joinCode}
            </p>

            <div className="form-stack" style={{ marginTop: 28 }}>
              <Link className="btn btn-dark btn-block" href={`/session/${meeting.joinCode}`}>
                Start meeting
              </Link>
              <button
                className="btn btn-outline btn-block"
                disabled={busy}
                onClick={async () => {
                  if (!confirm("End this meeting for everyone?")) return;
                  if (await call("PATCH", { status: "ended" })) router.refresh();
                }}
              >
                End meeting
              </button>
            </div>
          </>
        ) : (
          <p className="notice" role="status">
            This meeting has ended.
          </p>
        )}

        {error && (
          <p className="form-error" role="alert" style={{ marginTop: 16 }}>
            {error}
          </p>
        )}

        <div style={{ marginTop: 40, display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
          <Link href="/host" className="btn-ghost">
            All meetings
          </Link>
          <button
            className="btn-danger"
            disabled={busy}
            onClick={async () => {
              if (!confirm("Delete this meeting and everything saved with it? This cannot be undone.")) return;
              if (await call("DELETE")) router.push("/host");
            }}
          >
            Delete meeting
          </button>
        </div>
      </div>
    </div>
  );
}
