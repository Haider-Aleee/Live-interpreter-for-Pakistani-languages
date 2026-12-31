/** Cookie-bound Supabase client for host sign-in (publishable key; RLS applies). */
import { createServerClient } from "@supabase/ssr";

export interface CookieReader {
  getAll(): { name: string; value: string }[];
}
export interface CookieWriter {
  set(name: string, value: string, options: Record<string, unknown>): void;
}

export function createSupabaseServerClient(cookies: CookieReader, writer?: CookieWriter) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => cookies.getAll(),
        setAll: (toSet) => {
          if (!writer) return; // read-only contexts: the proxy refreshes sessions
          try {
            for (const { name, value, options } of toSet) writer.set(name, value, options);
          } catch {
            // Server Components cannot set cookies; the proxy handles refresh.
          }
        },
      },
    },
  );
}
