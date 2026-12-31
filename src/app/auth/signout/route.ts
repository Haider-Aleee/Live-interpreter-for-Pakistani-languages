import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const res = NextResponse.redirect(new URL("/", request.nextUrl.origin), { status: 303 });
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    await createSupabaseServerClient(request.cookies, res.cookies).auth.signOut();
  }
  return res;
}
