/**
 * Picks the providers for data, host sign-in and LiveKit. This is the only
 * file that names them: swapping a provider means changing one module here.
 *
 * BACKEND=memory (tests and the browser test server) uses in-memory data, a
 * fake sign-in and a fake LiveKit, and is refused in production.
 */
import { FakeHostAuth, SupabaseHostAuth, type HostAuth } from "./auth";
import { MemoryStore } from "./data/memory-store";
import { SupabaseStore } from "./data/supabase-store";
import type { MeetingStore } from "./data/types";
import { FakeLiveKitGateway, LiveKitCloudGateway, type LiveKitGateway } from "./livekit";

export interface Backend {
  kind: "cloud" | "memory";
  store: MeetingStore;
  auth: HostAuth;
  livekit: LiveKitGateway;
  guestSecret: string;
  internalSecret: string;
}

export class MissingEnvError extends Error {
  constructor(public missing: string[]) {
    super(`Missing required environment variables: ${missing.join(", ")}`);
  }
}

const CLOUD_ENV = [
  "LIVEKIT_URL",
  "LIVEKIT_API_KEY",
  "LIVEKIT_API_SECRET",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "GUEST_SESSION_SECRET",
  "INTERNAL_API_SECRET",
  "APP_URL",
] as const;

const g = globalThis as { __backend?: Backend };

export function getBackend(): Backend {
  if (g.__backend) return g.__backend;
  const env = process.env;
  if (env.BACKEND === "memory") {
    if (env.NODE_ENV === "production") {
      throw new Error("BACKEND=memory is for tests and cannot run in production");
    }
    g.__backend = {
      kind: "memory",
      store: new MemoryStore(),
      auth: new FakeHostAuth(),
      livekit: new FakeLiveKitGateway(),
      guestSecret: env.GUEST_SESSION_SECRET || "test-guest-secret",
      internalSecret: env.INTERNAL_API_SECRET || "test-internal-secret",
    };
    return g.__backend;
  }
  const missing = CLOUD_ENV.filter((k) => !env[k]?.trim());
  if (missing.length) throw new MissingEnvError(missing);
  g.__backend = {
    kind: "cloud",
    store: new SupabaseStore(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SECRET_KEY!),
    auth: new SupabaseHostAuth(),
    livekit: new LiveKitCloudGateway(env.LIVEKIT_URL!, env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!),
    guestSecret: env.GUEST_SESSION_SECRET!,
    internalSecret: env.INTERNAL_API_SECRET!,
  };
  return g.__backend;
}

/** Tests only. */
export function setBackendForTests(b: Backend | undefined) {
  g.__backend = b;
}
