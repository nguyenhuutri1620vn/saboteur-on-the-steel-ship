import { describe, expect, it } from "vitest";
import { tryCreate } from "./tryCreate";

describe("tryCreate", () => {
  it("returns the created value", () => {
    expect(tryCreate(() => 42)).toBe(42);
  });

  it("returns null when creation throws (no WebGL in an in-app browser)", () => {
    expect(
      tryCreate(() => {
        throw new Error("Error creating WebGL context.");
      }),
    ).toBeNull();
  });
});
