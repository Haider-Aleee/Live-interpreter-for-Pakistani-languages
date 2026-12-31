/**
 * Fixed-window rate limiter, in memory. On serverless hosts each instance keeps
 * its own counts, so this limits bursts per instance, not globally; see
 * docs/decisions/0004-meetings.md.
 */
interface Window {
  start: number;
  count: number;
}

const store: Map<string, Window> =
  ((globalThis as Record<string, unknown>).__rateLimitStore as Map<string, Window>) ??
  ((globalThis as Record<string, unknown>).__rateLimitStore = new Map<string, Window>());

export interface RateLimitResult {
  ok: boolean;
  retryAfterSeconds: number;
}

export function rateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number },
  now = Date.now(),
): RateLimitResult {
  const w = store.get(key);
  if (!w || now - w.start >= windowMs) {
    store.set(key, { start: now, count: 1 });
    if (store.size > 10_000) prune(now, windowMs);
    return { ok: true, retryAfterSeconds: 0 };
  }
  w.count += 1;
  if (w.count > limit) {
    return { ok: false, retryAfterSeconds: Math.ceil((w.start + windowMs - now) / 1000) };
  }
  return { ok: true, retryAfterSeconds: 0 };
}

function prune(now: number, windowMs: number) {
  for (const [k, w] of store) if (now - w.start >= windowMs) store.delete(k);
}

export function resetRateLimits() {
  store.clear();
}

/** Client address for rate limiting. Behind Vercel, x-forwarded-for is set by the platform. */
export function clientKey(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  return (fwd?.split(",")[0] ?? headers.get("x-real-ip") ?? "unknown").trim();
}

export const LIMITS = {
  token: { limit: 20, windowMs: 60_000 },
  flags: { limit: 30, windowMs: 60_000 },
  createMeeting: { limit: 10, windowMs: 60_000 },
};
