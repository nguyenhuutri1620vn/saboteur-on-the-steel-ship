import { describe, expect, it } from "vitest";
import { loadName, saveName } from "./nameStore";

function mapStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("nameStore", () => {
  it("round-trips a trimmed name", () => {
    const s = mapStorage();
    saveName(s, "  Trí  ");
    expect(loadName(s)).toBe("Trí");
  });
  it("returns empty for missing storage or throwing storage", () => {
    const bad = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(loadName(null)).toBe("");
    expect(loadName(bad)).toBe("");
    expect(() => saveName(bad, "x")).not.toThrow();
  });
});
