import { describe, expect, it } from "vitest";
import { clearResume, loadResume, saveResume } from "./resumeStore";

function memory() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe("resumeStore", () => {
  it("round-trips and clears", () => {
    const s = memory();
    expect(loadResume(s)).toBeNull();
    saveResume(s, { matchId: "m1", name: "Ann" });
    expect(loadResume(s)).toEqual({ matchId: "m1", name: "Ann" });
    clearResume(s);
    expect(loadResume(s)).toBeNull();
  });

  it("ignores garbage and missing storage", () => {
    const s = memory();
    s.setItem("steelmutiny.resume", "{not json");
    expect(loadResume(s)).toBeNull();
    s.setItem("steelmutiny.resume", JSON.stringify({ matchId: 3 }));
    expect(loadResume(s)).toBeNull();
    expect(loadResume(null)).toBeNull();
  });
});
