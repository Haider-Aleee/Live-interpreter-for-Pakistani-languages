import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["@livekit/rtc-node", "ws"],
  // Development only: lets a second laptop use the dev server through a
  // Cloudflare quick tunnel (docs/local-trial.md). Ignored by production builds.
  allowedDevOrigins: ["*.trycloudflare.com"],
};

export default nextConfig;
