"use client";

import { useEffect, useRef, useState } from "react";

type State = "idle" | "testing" | "refused" | "unsupported";

/** Optional microphone check before joining: shows a live level meter. */
export default function MicTest() {
  const [state, setState] = useState<State>("idle");
  const [level, setLevel] = useState(0);
  const stop = useRef<() => void>(() => undefined);

  useEffect(() => () => stop.current(), []);

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState("unsupported");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let raf = 0;
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += (v - 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / data.length) / 40));
        raf = requestAnimationFrame(tick);
      };
      tick();
      setState("testing");
      stop.current = () => {
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
      };
    } catch {
      setState("refused");
    }
  }

  function end() {
    stop.current();
    stop.current = () => undefined;
    setState("idle");
    setLevel(0);
  }

  return (
    <div className="field">
      <span className="label">Microphone test</span>
      {state === "testing" ? (
        <div className="mic-test">
          <div
            className="meter"
            role="meter"
            aria-label="Microphone level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(level * 100)}
          >
            <div className="meter-fill" style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
          <p className="body-sm">Say something: the bar should move.</p>
          <button type="button" className="btn btn-outline btn-small" onClick={end}>
            Stop test
          </button>
        </div>
      ) : (
        <button type="button" className="btn btn-outline btn-small" onClick={start}>
          Test my microphone
        </button>
      )}
      {state === "refused" && (
        <p className="form-error" role="alert">
          Your microphone is blocked. Allow it in your browser&apos;s site settings to speak in the meeting. You can
          still join and listen.
        </p>
      )}
      {state === "unsupported" && (
        <p className="form-error" role="alert">
          This browser cannot use a microphone here. You can still join and listen.
        </p>
      )}
    </div>
  );
}
