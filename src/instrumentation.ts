/** Runs once when the server starts: name any missing configuration in the logs. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getBackend, MissingEnvError } = await import("./lib/backend");
  try {
    const b = getBackend();
    if (b.kind === "memory") console.warn("BACKEND=memory: test backend, data is not saved");
  } catch (e) {
    if (e instanceof MissingEnvError) console.error(e.message);
    else throw e;
  }
}
