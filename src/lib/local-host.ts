/** Local trial sign-in is only allowed from the computer running the app. */
const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isLocalHostname(hostname: string | null | undefined): boolean {
  return !!hostname && LOCAL_HOSTNAMES.has(hostname.toLowerCase());
}
