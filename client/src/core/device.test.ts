import { describe, expect, it, vi } from "vitest";
import { keepScreenOn, vibrate } from "./device";

function fakeDoc() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: string, l: () => void) => void listeners.add(l),
    removeEventListener: (_: string, l: () => void) => void listeners.delete(l),
    fire() {
      for (const l of listeners) l();
    },
    listeners,
  };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("keepScreenOn", () => {
  it("does nothing without the Wake Lock API", () => {
    const doc = fakeDoc();
    keepScreenOn({}, doc as never)();
    expect(doc.listeners.size).toBe(0);
  });

  it("requests the lock, re-requests when visible again, releases on stop", async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release }));
    const doc = fakeDoc();
    const stop = keepScreenOn({ wakeLock: { request } }, doc as never);
    await flush();
    expect(request).toHaveBeenCalledTimes(1);
    doc.visibilityState = "hidden";
    doc.fire();
    expect(request).toHaveBeenCalledTimes(1);
    doc.visibilityState = "visible";
    doc.fire();
    await flush();
    expect(request).toHaveBeenCalledTimes(2);
    stop();
    expect(release).toHaveBeenCalled();
    expect(doc.listeners.size).toBe(0);
  });

  it("survives a refused request", async () => {
    const doc = fakeDoc();
    const stop = keepScreenOn({ wakeLock: { request: () => Promise.reject(new Error("no")) } }, doc as never);
    await flush();
    stop();
  });
});

describe("vibrate", () => {
  it("is a no-op where unsupported and calls through where supported", () => {
    vibrate({}, 100);
    const v = vi.fn(() => true);
    vibrate({ vibrate: v }, [50, 30, 50]);
    expect(v).toHaveBeenCalledWith([50, 30, 50]);
  });
});
