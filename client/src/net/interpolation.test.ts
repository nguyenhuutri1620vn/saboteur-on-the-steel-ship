import { describe, expect, it } from "vitest";
import { InterpolationBuffer, ServerClock } from "./interpolation";

const st = (x: number, level = 0) => ({ x, z: 0, level, heading: 0 });

describe("InterpolationBuffer", () => {
  it("blends between the two snapshots around the render tick", () => {
    const b = new InterpolationBuffer();
    b.push(10, [{ slot: 1, state: st(0) }]);
    b.push(11, [{ slot: 1, state: st(1) }]);
    expect(b.sample(1, 10.25)?.x).toBeCloseTo(0.25);
  });
  it("clamps outside the known range (no extrapolation)", () => {
    const b = new InterpolationBuffer();
    b.push(10, [{ slot: 1, state: st(0) }]);
    b.push(11, [{ slot: 1, state: st(1) }]);
    expect(b.sample(1, 5)?.x).toBe(0);
    expect(b.sample(1, 50)?.x).toBe(1);
  });
  it("does not blend across a level change", () => {
    const b = new InterpolationBuffer();
    b.push(10, [{ slot: 1, state: st(0, 0) }]);
    b.push(11, [{ slot: 1, state: st(5, 1) }]);
    expect(b.sample(1, 10.5)).toMatchObject({ x: 5, level: 1 });
  });
  it("forgets players missing from the latest snapshot and ignores old ticks", () => {
    const b = new InterpolationBuffer();
    b.push(10, [{ slot: 1, state: st(0) }, { slot: 2, state: st(0) }]);
    b.push(9, [{ slot: 1, state: st(9) }, { slot: 2, state: st(0) }]);
    b.push(11, [{ slot: 1, state: st(1) }]);
    expect(b.slots()).toEqual([1]);
    expect(b.sample(2, 10)).toBeNull();
    expect(b.sample(1, 10)?.x).toBe(0);
  });
});

describe("ServerClock", () => {
  it("renders 100 ms behind the newest snapshot", () => {
    const c = new ServerClock(50);
    c.onSnapshot(100, 1000);
    expect(c.renderTick(1000)).toBeCloseTo(98);
    expect(c.renderTick(1025)).toBeCloseTo(98.5);
  });
  it("jumps forward for early packets but only drifts for late ones", () => {
    const c = new ServerClock(50);
    c.onSnapshot(100, 1000);
    c.onSnapshot(101, 1040); // 10 ms early
    expect(c.renderTick(1040)).toBeCloseTo(99);
    c.onSnapshot(102, 1200); // very late
    expect(c.renderTick(1200)).toBeGreaterThan(102 - 2);
  });
});
