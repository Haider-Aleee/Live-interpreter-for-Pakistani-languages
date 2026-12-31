"use client";

import { useId, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export default function LoginForm({ next, failed }: { next: string; failed: boolean }) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}` },
      });
      setState(error ? "error" : "sent");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="page">
      <div className="container">
        <h1 className="display display-lg" style={{ marginBottom: 8 }}>
          Host sign-in
        </h1>
        <p className="body" style={{ marginBottom: 28 }}>
          Hosts create meetings. Guests do not need an account: they join with a link.
        </p>
        {failed && (
          <p className="form-error" role="alert" style={{ marginBottom: 16 }}>
            That sign-in link did not work or has expired. Request a new one.
          </p>
        )}
        {state === "sent" ? (
          <p className="notice" role="status">
            Check your email for a sign-in link. It works once and expires in an hour.
          </p>
        ) : (
          <form onSubmit={submit} className="form-stack">
            <div className="field">
              <label className="label" htmlFor={id}>
                Email
              </label>
              <input
                id={id}
                type="email"
                className="text-field"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>
            {state === "error" && (
              <p className="form-error" role="alert">
                Could not send the link. Check the address, wait a minute, and try again.
              </p>
            )}
            <button className="btn btn-dark btn-block" disabled={!email.trim() || state === "sending"}>
              {state === "sending" ? "Sending…" : "Email me a sign-in link"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
