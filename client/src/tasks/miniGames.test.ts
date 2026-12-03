import { describe, expect, it } from "vitest";
import { codeChoices, crateCode } from "./miniGames";

function seq(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length]!;
}

describe("crate codes", () => {
  it("formats XX-XX from the invite alphabet", () => {
    expect(crateCode(seq([0, 0.5, 0.99, 0.1]))).toMatch(/^[A-Z2-9]{2}-[A-Z2-9]{2}$/);
  });

  it("gives three distinct choices including the answer", () => {
    const rand = seq([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.15, 0.25, 0.35]);
    const choices = codeChoices("AB-CD", rand);
    expect(choices).toHaveLength(3);
    expect(new Set(choices).size).toBe(3);
    expect(choices).toContain("AB-CD");
  });
});
