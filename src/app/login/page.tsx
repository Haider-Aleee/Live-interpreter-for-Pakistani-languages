import type { Metadata } from "next";
import { headers } from "next/headers";
import { isDevBackend } from "@/lib/backend";
import { isLocalHostname } from "@/lib/local-host";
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
    const hostname = ((await headers()).get("host") ?? "").replace(/:\d+$/, "");
    if (!isLocalHostname(hostname)) {
      return (
        <div className="page">
          <div className="container" role="alert">
            <h1 className="display display-md" style={{ marginBottom: 12 }}>
              Host pages are not available here
            </h1>
            <p className="body">
              In the local trial, only the computer running the app can be the host. If you were sent a
              meeting link, open that link to join.
            </p>
          </div>
        </div>
      );
    }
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
