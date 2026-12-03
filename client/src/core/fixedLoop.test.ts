import { describe, expect, it } from "vitest";
import { FixedLoop } from "./fixedLoop";

describe("FixedLoop", () => {
  it("runs one tick per step and reports the remainder as alpha", () => {
    let ticks = 0;
    const loop = new FixedLoop(0.05, () => ticks++);
    expect(loop.advance(0.016)).toBeCloseTo(0.32);
    expect(ticks).toBe(0);
    loop.advance(0.04);
    expect(ticks).toBe(1);
    loop.advance(0.1);
    expect(ticks).toBe(3);
  });
  it("caps huge frames", () => {
    let ticks = 0;
    new FixedLoop(0.05, () => ticks++).advance(10);
    expect(ticks).toBe(5);
  });
  it("ignores negative frame times", () => {
    let ticks = 0;
    expect(new FixedLoop(0.05, () => ticks++).advance(-1)).toBe(0);
  });
});
