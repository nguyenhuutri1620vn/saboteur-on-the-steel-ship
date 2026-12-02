import { describe, expect, it } from "vitest";
import { getOrCreateDeviceId } from "./deviceId";

function mapStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    raw: m,
  };
}

describe("getOrCreateDeviceId", () => {
  it("creates and stores an id once", () => {
    const s = mapStorage();
    let calls = 0;
    const makeId = () => `id-${++calls}`;
    expect(getOrCreateDeviceId(s, makeId)).toBe("id-1");
    expect(getOrCreateDeviceId(s, makeId)).toBe("id-1");
    expect(calls).toBe(1);
    expect(s.raw.get("steelmutiny.deviceId")).toBe("id-1");
  });

  it("survives storage that throws (Safari private mode)", () => {
    const bad = {
      getItem: (): string | null => {
        throw new Error("denied");
      },
      setItem: (): void => {
        throw new Error("denied");
      },
    };
    expect(getOrCreateDeviceId(bad, () => "fresh")).toBe("fresh");
  });

  it("works with null storage", () => {
    expect(getOrCreateDeviceId(null, () => "m")).toBe("m");
  });
});
