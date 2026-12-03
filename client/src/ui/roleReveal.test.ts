import { describe, expect, it } from "vitest";
import { roleRevealText } from "./roleReveal";

describe("roleRevealText", () => {
  it("sailor", () => {
    expect(roleRevealText({ role: "sailor", teammates: [] }, []).title).toBe("You are a SAILOR");
  });
  it("saboteur with teammates lists them", () => {
    const t = roleRevealText({ role: "saboteur", teammates: ["u2"] }, ["Bob"]);
    expect(t.title).toBe("You are a SABOTEUR");
    expect(t.detail).toContain("Bob");
  });
});
