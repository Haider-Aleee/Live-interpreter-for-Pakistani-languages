/**
 * Requires host sign-in for /host pages; refreshes the Supabase session cookie
 * for host API calls. Guests pass: join pages and /api/token never need sign-in.
 * Routes still check permission themselves; this is only the first gate.
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { FAKE_HOST_COOKIE } from "@/lib/auth";

function toLogin(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(request.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

export async function proxy(request: NextRequest) {
  const isHostPage = request.nextUrl.pathname.startsWith("/host");

  const devBackend = process.env.BACKEND === "memory" || process.env.BACKEND === "local";
  if (devBackend && process.env.NODE_ENV !== "production") {
    if (isHostPage && !request.cookies.get(FAKE_HOST_COOKIE)) return toLogin(request);
    return NextResponse.next();
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return isHostPage ? toLogin(request) : NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  if (isHostPage && !data?.claims) return toLogin(request);
  return response;
}

export const config = {
  matcher: ["/host/:path*", "/api/meetings/:path*", "/api/token"],
};
