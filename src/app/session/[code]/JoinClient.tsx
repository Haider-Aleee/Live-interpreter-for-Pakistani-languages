"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Room } from "livekit-client";
import { availableLanguages, type LangCode } from "@/lib/languages";
import type { JoinInfo } from "@/lib/meetings";
import MicTest from "./MicTest";
import RoomClient, { type RoomSession } from "./room/RoomClient";

const SAVED_NAME = "li.name";
const SAVED_LANG = "li.lang";

const ERRORS: Record<string, string> = {
  meeting_ended: "This meeting has ended.",
  meeting_full: "This meeting is full (5 people).",
  not_found: "No meeting has this code.",
  rate_limited: "Too many attempts. Wait a moment and try again.",
  unavailable: "The service is not available right now.",
};

function readSaved(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
const subscribeNoop = () => () => undefined;

export default function JoinClient({ info, punjabiEnabled }: { info: JoinInfo; punjabiEnabled: boolean }) {
  const router = useRouter();
  const ids = { name: useId(), lang: useId(), consent: useId(), earphones: useId() };
  const languages = availableLanguages(punjabiEnabled);

  // Prefill from this device without a hydration mismatch.
  const savedName = useSyncExternalStore(subscribeNoop, () => readSaved(SAVED_NAME), () => "");
  const savedLang = useSyncExternalStore(subscribeNoop, () => readSaved(SAVED_LANG), () => "");
  const [name, setName] = useState<string | null>(null);
  const [lang, setLang] = useState<LangCode | null>(null);
  const [consent, setConsent] = useState(false);
  const [earphones, setEarphones] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<RoomSession | null>(null);

  const nameValue = name ?? savedName;
  const langValue: LangCode =
    lang ?? (languages.some((l) => l.code === savedLang) ? (savedLang as LangCode) : languages[0].code);
  const needsEarphones = info.mode === "room";
  const canJoin = nameValue.trim().length > 0 && consent && (!needsEarphones || earphones) && !busy;

  async function join(e?: React.FormEvent) {
    e?.preventDefault();
    if (!canJoin && !session) return;
    setBusy(true);
    setError(null);

    // Phone browsers only play sound after a tap: unlock audio now, inside the tap.
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    // Started inside the tap; not awaited (it settles once playback is allowed).
    void room.startAudio().catch(() => undefined);

    try {
      const res = await fetch("/api/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: info.code, name: nameValue, lang: langValue, consent: true }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(ERRORS[body?.error?.code] ?? body?.error?.message ?? "Could not join. Try again.");
        setBusy(false);
        return;
      }
      try {
        window.localStorage.setItem(SAVED_NAME, nameValue.trim());
        window.localStorage.setItem(SAVED_LANG, langValue);
      } catch {
        // Storage blocked: nothing to prefill next time.
      }
      setSession({
        room,
        token: body.token,
        serverUrl: body.serverUrl,
        meetingTitle: body.meeting.title,
        mode: body.meeting.mode,
        isTranscriptSaved: body.meeting.isTranscriptSaved,
        inviteUrl: `${window.location.origin}/session/${info.code}`,
        lang: langValue,
      });
    } catch {
      setError("Could not reach the server. Check your internet and try again.");
    }
    setBusy(false);
  }

  if (session) {
    return (
      <RoomClient
        session={session}
        onLeave={() => router.push("/")}
        onRejoin={() => {
          setSession(null);
          void join();
        }}
      />
    );
  }

  return (
    <div className="page">
      <form className="container" onSubmit={join} noValidate>
        <p className="label enter" style={{ marginBottom: 8 }}>
          {info.mode === "room" ? "In-room meeting" : "Online meeting"}
        </p>
        <h1 className="display display-lg enter" style={{ marginBottom: 8 }}>
          {info.title}
        </h1>
        <p className="body enter-d1" style={{ marginBottom: 28 }}>
          Choose your language. You will speak in it and hear everyone else in it.
        </p>

        <div className="form-stack enter-d2">
          <div className="field">
            <label className="label" htmlFor={ids.name}>
              Your name
            </label>
            <input
              id={ids.name}
              className="text-field"
              value={nameValue}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoComplete="name"
              required
            />
          </div>

          <div className="field">
            <label className="label" htmlFor={ids.lang}>
              Your language
            </label>
            <select
              id={ids.lang}
              className="select-field"
              value={langValue}
              onChange={(e) => setLang(e.target.value as LangCode)}
            >
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                  {l.code !== "en" ? ` (${l.nativeName})` : ""}
                </option>
              ))}
            </select>
          </div>

          <MicTest />

          <div className="notice">
            <strong>Wear earphones.</strong> Translated speech plays in your ears; without earphones others&apos;
            microphones pick it up.
          </div>
          {needsEarphones && (
            <label className="check" htmlFor={ids.earphones}>
              <input
                id={ids.earphones}
                type="checkbox"
                checked={earphones}
                onChange={(e) => setEarphones(e.target.checked)}
              />
              <span>I am wearing earphones.</span>
            </label>
          )}

          <label className="check" htmlFor={ids.consent}>
            <input id={ids.consent} type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>
              I understand that my speech is sent to an AI provider (Google Gemini) to be translated.{" "}
              {info.isTranscriptSaved
                ? "The host saves a written transcript of this meeting."
                : "No transcript of this meeting is saved."}{" "}
              Audio is never recorded.
            </span>
          </label>
        </div>

        {error && (
          <p className="form-error" role="alert" style={{ marginTop: 16 }}>
            {error}
          </p>
        )}

        <button type="submit" className="btn btn-dark btn-block" disabled={!canJoin} style={{ marginTop: 24 }}>
          {busy ? "Joining…" : "Join"}
        </button>
        <p className="mono" style={{ marginTop: 16 }}>
          Your microphone stays off until you tap to speak.
        </p>
      </form>
    </div>
  );
}
