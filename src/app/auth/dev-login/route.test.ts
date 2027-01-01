import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

afterEach(() => vi.unstubAllEnvs());

function login(url: string) {
  const body = new URLSearchParams({ next: "/host" });
  return POST(new NextRequest(url, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } }));
}

describe("local trial sign-in", () => {
  it("works on this computer (localhost)", async () => {
    vi.stubEnv("BACKEND", "local");
    vi.stubEnv("NODE_ENV", "development");
    const res = await login("http://localhost:3000/auth/dev-login");
    expect(res.status).toBe(303);
    expect(res.headers.get("set-cookie")).toMatch(/e2e_host=/);
  });

  it("is refused through a tunnel or any other host name", async () => {
    vi.stubEnv("BACKEND", "local");
    vi.stubEnv("NODE_ENV", "development");
    const res = await login("https://random-words.trycloudflare.com/auth/dev-login");
    expect(res.status).toBe(404);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("is refused with the real backend or in production", async () => {
    vi.stubEnv("BACKEND", "");
    expect((await login("http://localhost:3000/auth/dev-login")).status).toBe(404);
    vi.stubEnv("BACKEND", "local");
    vi.stubEnv("NODE_ENV", "production");
    expect((await login("http://localhost:3000/auth/dev-login")).status).toBe(404);
  });
});
