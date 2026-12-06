/**
 * Small, feature-checked wrappers for phone APIs. Every one is optional: iOS Safari has
 * no Vibration API, and Wake Lock needs iOS 16.4+, so each call quietly does nothing
 * where unsupported.
 */

interface WakeLockSentinelLike {
  release(): Promise<void>;
}
interface WakeLockNavigator {
  wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> };
  vibrate?: (pattern: number | number[]) => boolean;
}
type VisibilityDoc = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/** Buzzes the phone if it can (Android Chrome); never throws. */
export function vibrate(nav: WakeLockNavigator, pattern: number | number[]): void {
  try {
    if (typeof nav.vibrate === "function") nav.vibrate(pattern);
  } catch {
    // ignore
  }
}

/**
 * Keeps the screen on while a match runs (a player standing still in a meeting must not
 * have the phone lock). The browser drops the lock when the page is hidden, so it is
 * requested again whenever the page comes back. Returns a function that releases it.
 */
export function keepScreenOn(nav: WakeLockNavigator, doc: VisibilityDoc): () => void {
  const api = nav.wakeLock;
  if (!api) return () => {};
  let sentinel: WakeLockSentinelLike | null = null;
  let active = true;
  const request = () => {
    if (!active || doc.visibilityState !== "visible") return;
    api.request("screen").then(
      (s) => {
        if (active) sentinel = s;
        else void s.release().catch(() => {});
      },
      () => {}, // e.g. battery saver: not fatal
    );
  };
  doc.addEventListener("visibilitychange", request);
  request();
  return () => {
    active = false;
    doc.removeEventListener("visibilitychange", request);
    void sentinel?.release().catch(() => {});
    sentinel = null;
  };
}
