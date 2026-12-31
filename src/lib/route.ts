/** Shared route-handler plumbing: backend errors become consistent JSON. */
import type { NextRequest } from "next/server";
import { getBackend, MissingEnvError, type Backend } from "./backend";
import type { Host } from "./auth";
import { jsonError } from "./http";
import { uuidSchema } from "./schemas";

type Handler<C> = (req: NextRequest, ctx: C, b: Backend) => Promise<Response>;

export function route<C>(handler: Handler<C>) {
  return async (req: NextRequest, ctx: C): Promise<Response> => {
    let b: Backend;
    try {
      b = getBackend();
    } catch (e) {
      if (e instanceof MissingEnvError) {
        console.error(e.message); // names the variables in server logs only
        return jsonError(503, "unavailable", "Service is not configured");
      }
      throw e;
    }
    try {
      return await handler(req, ctx, b);
    } catch (e) {
      console.error("request failed:", e instanceof Error ? e.message : "unknown error");
      return jsonError(500, "internal", "Something went wrong");
    }
  };
}

export async function requireHost(
  req: NextRequest,
  b: Backend,
): Promise<{ host: Host } | { response: Response }> {
  const host = await b.auth.getHost(req.cookies);
  if (!host) return { response: jsonError(401, "unauthorized", "Sign in as a host") };
  return { host };
}

export function validId(id: string): boolean {
  return uuidSchema.safeParse(id).success;
}
