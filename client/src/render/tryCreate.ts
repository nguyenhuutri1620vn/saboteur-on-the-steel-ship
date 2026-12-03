/** Runs a factory that may throw (e.g. WebGL context creation) and returns null instead of crashing. */
export function tryCreate<T>(create: () => T): T | null {
  try {
    return create();
  } catch (err) {
    console.warn("creation failed", err);
    return null;
  }
}
