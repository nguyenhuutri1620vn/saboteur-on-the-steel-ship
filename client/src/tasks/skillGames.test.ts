import { describe, expect, it } from "vitest";
import {
  BREAKER_COUNT,
  CHANNEL,
  FURNACE_RULE,
  RAM_RULE,
  breakerOrder,
  breakerPress,
  channelInfo,
  dragShell,
  gaugeTap,
  lockCode,
  needleAt,
  newGauge,
  reefScore,
  reelDigit,
  spawnSpot,
  spotAlive,
} from "./skillGames";

const half = () => 0.5;

describe("sweeping gauge", () => {
  it("sweeps 0 → 1 → 0 over one period", () => {
    expect(needleAt(0, 1000)).toBe(0);
    expect(needleAt(250, 1000)).toBeCloseTo(0.5);
    expect(needleAt(500, 1000)).toBeCloseTo(1);
    expect(needleAt(750, 1000)).toBeCloseTo(0.5);
    expect(needleAt(1000, 1000)).toBeCloseTo(0);
  });

  it("needs five hits in the zone and shrinks the zone", () => {
    let s = newGauge(FURNACE_RULE, half);
    expect(s.center).toBe(0.5);
    let done = false;
    for (let i = 0; i < 5; i++) {
      const before = s.half;
      const r = gaugeTap(s, s.center, FURNACE_RULE, half);
      expect(r.hit).toBe(true);
      expect(r.state.half).toBeLessThanOrEqual(before);
      s = r.state;
      done = r.done;
    }
    expect(done).toBe(true);
    expect(s.half).toBeGreaterThanOrEqual(FURNACE_RULE.minHalf);
  });

  it("a furnace miss spills coal (−1, never below 0)", () => {
    let s = newGauge(FURNACE_RULE, half);
    s = gaugeTap(s, 0.5, FURNACE_RULE, half).state;
    const miss = gaugeTap(s, 0.99, FURNACE_RULE, half);
    expect(miss.hit).toBe(false);
    expect(miss.state.hits).toBe(0);
    expect(gaugeTap(miss.state, 0.99, FURNACE_RULE, half).state.hits).toBe(0);
  });

  it("a ramming miss costs nothing and three hits finish", () => {
    let s = newGauge(RAM_RULE, half);
    expect(gaugeTap(s, 0, RAM_RULE).state.hits).toBe(0);
    for (let i = 0; i < 3; i++) s = gaugeTap(s, s.center, RAM_RULE, half).state;
    expect(s.hits).toBe(3);
  });
});

describe("reefs", () => {
  it("reefs and decoys expire; decoys cost a point", () => {
    const reef = spawnSpot(1, 0, () => 0.9);
    const decoy = spawnSpot(2, 0, () => 0.1);
    expect(reef.decoy).toBe(false);
    expect(decoy.decoy).toBe(true);
    expect(spotAlive(reef, 1000)).toBe(true);
    expect(spotAlive(reef, 1200)).toBe(false);
    expect(reefScore(2, reef)).toBe(3);
    expect(reefScore(2, decoy)).toBe(1);
    expect(reefScore(0, decoy)).toBe(0);
  });
});

describe("lock reels", () => {
  it("codes are three digits and reels roll", () => {
    expect(lockCode()).toMatch(/^\d{3}$/);
    expect(reelDigit(0, 7)).toBe(7);
    expect(reelDigit(220, 7)).toBe(8);
    expect(reelDigit(220 * 3, 9)).toBe(2);
  });
});

describe("shell channel", () => {
  it("measures distance and progress along the channel", () => {
    expect(channelInfo(CHANNEL[0]!)).toEqual({ dist: 0, progress: 0 });
    expect(channelInfo(CHANNEL[CHANNEL.length - 1]!).progress).toBeCloseTo(1);
    expect(channelInfo([60, 140]).dist).toBeCloseTo(10);
  });

  it("a swipe across the wall fails even if both ends are inside", () => {
    // From the first leg straight to the second horizontal leg cuts through the wall.
    expect(dragShell([60, 130], [150, 40]).result).toBe("wall");
    expect(dragShell([30, 130], [100, 132]).result).toBe("ok");
  });

  it("following the centre line reaches the end", () => {
    let pos = CHANNEL[0]!;
    let last = "ok";
    for (const p of CHANNEL.slice(1)) {
      last = dragShell(pos, p).result;
      expect(last).not.toBe("wall");
      pos = p;
    }
    expect(last).toBe("done");
  });
});

describe("breakers", () => {
  it("order is a permutation", () => {
    expect([...breakerOrder()].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(breakerOrder()).toHaveLength(BREAKER_COUNT);
  });

  it("right order finishes, a wrong flip resets", () => {
    const order = [2, 0, 4, 1, 3];
    let f = 0;
    for (const i of order.slice(0, 4)) {
      const r = breakerPress(order, f, i);
      expect(r.result).toBe("ok");
      f = r.flipped;
    }
    expect(breakerPress(order, f, 3)).toEqual({ flipped: 5, result: "done" });
    expect(breakerPress(order, 3, 0)).toEqual({ flipped: 0, result: "wrong" });
  });
});
