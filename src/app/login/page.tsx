import type { Metadata } from "next";
import { isDevBackend } from "@/lib/backend";
import { safeNext } from "@/lib/safe-next";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "Sign in · Live Interpreter" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (isDevBackend() && process.env.NODE_ENV !== "production") {
    return (
      <div className="page">
        <form className="container form-stack" action="/auth/dev-login" method="post">
          <h1 className="display display-lg">Local trial</h1>
          <p className="notice">
            This app is running with <code>BACKEND={process.env.BACKEND}</code>: meetings are kept in memory and
            there is no email sign-in. Anyone using this browser is the test host.
          </p>
          <input type="hidden" name="next" value={next} />
          <button className="btn btn-dark btn-block">Continue as test host</button>
        </form>
      </div>
    );
  }
  return <LoginForm next={next} failed={sp.error === "link"} />;
}
