import { afterEach, describe, expect, it, vi } from "vitest";
import { getBackend, MissingEnvError, setBackendForTests } from "./backend";

afterEach(() => {
  setBackendForTests(undefined);
  vi.unstubAllEnvs();
});

describe("backend selection", () => {
  it("refuses the test and local backends in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BACKEND", "memory");
    expect(() => getBackend()).toThrow(/cannot run in production/);
    vi.stubEnv("BACKEND", "local");
    expect(() => getBackend()).toThrow(/cannot run in production/);
  });

  it("names every missing variable for the real backend", () => {
    vi.stubEnv("BACKEND", "");
    for (const k of ["LIVEKIT_URL", "SUPABASE_SECRET_KEY", "APP_URL"]) vi.stubEnv(k, "");
    try {
      getBackend();
      throw new Error("expected an error");
    } catch (e) {
      expect(e).toBeInstanceOf(MissingEnvError);
      expect((e as MissingEnvError).missing).toEqual(
        expect.arrayContaining(["LIVEKIT_URL", "SUPABASE_SECRET_KEY", "APP_URL"]),
      );
    }
  });

  it("local trial needs LiveKit and the internal secret only", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("BACKEND", "local");
    vi.stubEnv("LIVEKIT_URL", "wss://example.livekit.cloud");
    vi.stubEnv("LIVEKIT_API_KEY", "k");
    vi.stubEnv("LIVEKIT_API_SECRET", "s");
    vi.stubEnv("INTERNAL_API_SECRET", "i");
    const b = getBackend();
    expect(b.kind).toBe("local");
    expect(b.livekit.serverUrl).toBe("wss://example.livekit.cloud");
  });
});
