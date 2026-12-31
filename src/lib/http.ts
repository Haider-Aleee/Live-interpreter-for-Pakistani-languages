/** Consistent JSON errors: { error: { code, message, issues? } }. */
import { NextResponse } from "next/server";
import type { z } from "zod";

export type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "meeting_ended"
  | "meeting_full"
  | "rate_limited"
  | "unavailable"
  | "internal";

export function jsonError(
  status: number,
  code: ErrorCode,
  message: string,
  extra?: { issues?: { path: string; message: string }[]; retryAfterSeconds?: number },
): NextResponse {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (extra?.retryAfterSeconds) headers["Retry-After"] = String(extra.retryAfterSeconds);
  return NextResponse.json(
    { error: { code, message, ...(extra?.issues ? { issues: extra.issues } : {}) } },
    { status, headers },
  );
}

export function json<T>(data: T, init?: { status?: number }): NextResponse {
  return NextResponse.json(data, {
    status: init?.status ?? 200,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function parseBody<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<{ ok: true; data: z.infer<S> } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, response: jsonError(400, "bad_request", "Body must be JSON") };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    return {
      ok: false,
      response: jsonError(400, "bad_request", "Invalid request", {
        issues: result.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      }),
    };
  }
  return { ok: true, data: result.data };
}
