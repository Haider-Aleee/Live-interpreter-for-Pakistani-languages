/**
 * Host sign-in contract. `backend.ts` picks the implementation: Supabase Auth
 * (email link), or a fake for automated tests that is refused in production.
 */
import { createSupabaseServerClient, type CookieReader } from "./supabase/server";

export interface Host {
  id: string;
  email: string | null;
}

export interface HostAuth {
  /** The signed-in host, verified, or null. Reads cookies only. */
  getHost(cookies: CookieReader): Promise<Host | null>;
}

export class SupabaseHostAuth implements HostAuth {
  async getHost(cookies: CookieReader): Promise<Host | null> {
    const supabase = createSupabaseServerClient(cookies);
    // getClaims verifies the JWT; never trust getSession() on the server.
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data?.claims?.sub) return null;
    return { id: data.claims.sub, email: (data.claims.email as string) ?? null };
  }
}

/** Test-only: the host id is read from a plain cookie. Never enabled in production. */
export const FAKE_HOST_COOKIE = "e2e_host";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class FakeHostAuth implements HostAuth {
  async getHost(cookies: CookieReader): Promise<Host | null> {
    const value = cookies.getAll().find((c) => c.name === FAKE_HOST_COOKIE)?.value;
    return value && UUID.test(value) ? { id: value, email: "host@test.local" } : null;
  }
}
