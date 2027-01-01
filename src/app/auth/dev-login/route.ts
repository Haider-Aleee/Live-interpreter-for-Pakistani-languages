import { NextResponse, type NextRequest } from "next/server";
import { FAKE_HOST_COOKIE } from "@/lib/auth";
import { isDevBackend } from "@/lib/backend";
import { safeNext } from "@/lib/safe-next";

// Fixed id so the test host keeps its meetings while the server runs.
const LOCAL_HOST_ID = "00000000-0000-4000-8000-00000000d0d0";

/** Local trial only: sign in as the test host. Refused unless BACKEND=memory|local in development. */
export async function POST(request: NextRequest) {
  if (!isDevBackend() || process.env.NODE_ENV === "production") {
    return new NextResponse(null, { status: 404 });
  }
  const form = await request.formData();
  const next = safeNext(typeof form.get("next") === "string" ? (form.get("next") as string) : null);
  const res = NextResponse.redirect(new URL(next, request.nextUrl.origin), { status: 303 });
  res.cookies.set({
    name: FAKE_HOST_COOKIE,
    value: LOCAL_HOST_ID,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: request.nextUrl.protocol === "https:",
  });
  return res;
}
