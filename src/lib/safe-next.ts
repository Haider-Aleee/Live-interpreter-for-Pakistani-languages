/** Only same-site relative paths may be redirect targets after sign-in. */
export function safeNext(next: string | null | undefined, fallback = "/host"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return fallback;
  return next;
}
