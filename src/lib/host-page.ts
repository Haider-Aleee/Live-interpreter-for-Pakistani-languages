/** For host pages (server components): the verified host, or a redirect to sign-in. */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getBackend } from "./backend";

export async function requireHostPage(nextPath: string) {
  // Read cookies first: it marks the page as per-request (never prerendered).
  const cookieStore = await cookies();
  const b = getBackend();
  const host = await b.auth.getHost(cookieStore);
  if (!host) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  return { b, host };
}
