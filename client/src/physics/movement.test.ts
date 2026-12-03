import { describe, expect, it } from "vitest";
import { GameConfig } from "../shared/gameConfig";
import { SHIP_LAYOUT, insideRect, spaceAt, type Layout } from "./layout";
import { stepMovement, type MoveState } from "./movement";

const dt = 1 / GameConfig.tickHz;
const r = SHIP_LAYOUT.playerRadius;

/** A tiny test layout: a 10x10 room with one pillar and one transition. */
const box: Layout = {
  version: 1,
  playerRadius: 0.35,
  stationRadius: 1.5,
  stations: [],
  decor: [],
  levels: [
    {
      id: "a",
      floorY: 0,
      walls: [
        { box: [-5.3, -5.3, 5.3, -5], h: 1, kind: "wall" },
        { box: [-5.3, 5, 5.3, 5.3], h: 1, kind: "wall" },
        { box: [-5.3, -5.3, -5, 5.3], h: 1, kind: "wall" },
        { box: [5, -5.3, 5.3, 5.3], h: 1, kind: "wall" },
        { box: [1, -1, 2, 1], h: 1, kind: "wall" },
      ],
    },
    { id: "b", floorY: -4, walls: [] },
  ],
  spaces: [
    { id: "deck", level: "a", rect: [-5, -5, 5, 5] },
    { id: "hold", level: "b", rect: [-5, -5, 5, 5] },
  ],
  transitions: [{ id: "t", kind: "hatch", from: "a", rect: [-4, 3, -3, 4], to: "b", arrive: [0, 0] }],
  spawns: [[0, 0]],
};

const at = (x: number, z: number, level = "a"): MoveState => ({ x, z, level, heading: 0 });
function run(s: MoveState, ix: number, iz: number, ticks: number, layout = box): MoveState {
  for (let i = 0; i < ticks; i++) s = stepMovement(s, { x: ix, z: iz }, dt, layout);
  return s;
}

describe("stepMovement", () => {
  it("does not move inside the deadzone", () => {
    expect(stepMovement(at(0, 0), { x: 0.05, z: 0 }, dt, box)).toEqual(at(0, 0));
  });

  it("walks below the run threshold and runs above it", () => {
    expect(stepMovement(at(-3, -3), { x: 0.5, z: 0 }, dt, box).x).toBeCloseTo(-3 + GameConfig.walkSpeed * dt);
    expect(stepMovement(at(-3, -3), { x: 1, z: 0 }, dt, box).x).toBeCloseTo(-3 + GameConfig.runSpeed * dt);
  });

  it("scales speed (carrying a shell)", () => {
    expect(stepMovement(at(-3, -3), { x: 1, z: 0 }, dt, box, 0.5).x).toBeCloseTo(-3 + GameConfig.runSpeed * 0.5 * dt, 2);
  });

  it("normalizes diagonal input so it is not faster", () => {
    const s = stepMovement(at(-3, -3), { x: 1, z: 1 }, dt, box);
    expect(Math.hypot(s.x + 3, s.z + 3)).toBeCloseTo(GameConfig.runSpeed * dt);
  });

  it("sets heading to the movement direction and keeps it when idle", () => {
    const s = stepMovement(at(-3, -3), { x: 0, z: 1 }, dt, box);
    expect(s.heading).toBeCloseTo(Math.PI / 2);
    expect(stepMovement(s, { x: 0, z: 0 }, dt, box).heading).toBeCloseTo(Math.PI / 2);
  });

  it("stops at a wall", () => {
    const s = run(at(0, -3), 0, -1, 40);
    expect(s.z).toBeCloseTo(-5 + 0.35, 5);
  });

  it("slides along a wall when pushing diagonally into it", () => {
    const s = run(at(-3, -4), 1, -1, 10);
    expect(s.z).toBeCloseTo(-5 + 0.35, 5);
    // Only the along-wall component of the run survives: 10 ticks * speed*dt / sqrt(2).
    expect(s.x).toBeCloseTo(-3 + (10 * GameConfig.runSpeed * dt) / Math.SQRT2, 2);
  });

  it("does not tunnel through a thin wall with a huge dt", () => {
    // 13.5 m in one call, straight at the 2 m pillar: must stop on its near side.
    const s = stepMovement(at(1.5, 4), { x: 0, z: -1 }, 3, box);
    expect(s.z).toBeCloseTo(1 + 0.35, 5);
  });

  it("is pushed around a pillar, never inside it", () => {
    let s = at(-1, 0.1);
    for (let i = 0; i < 40; i++) {
      s = stepMovement(s, { x: 1, z: 0 }, dt, box);
      const inside = s.x > 1 - 0.35 + 1e-9 && s.x < 2 + 0.35 - 1e-9 && Math.abs(s.z) < 1;
      expect(inside).toBe(false);
    }
  });

  it("takes a transition when entering its zone", () => {
    const s = run(at(-3.5, 2), 0, 1, 5);
    expect(s).toMatchObject({ level: "b", x: 0, z: 0 });
  });
});

describe("ship layout", () => {
  const walls = (level: string) => SHIP_LAYOUT.levels.find((l) => l.id === level)!.walls;
  const clear = (level: string, x: number, z: number) =>
    walls(level).every(({ box: [x0, z0, x1, z1] }) => {
      const cx = Math.max(x0, Math.min(x, x1));
      const cz = Math.max(z0, Math.min(z, z1));
      return Math.hypot(x - cx, z - cz) >= r;
    });

  it("every station is reachable: in a space, clear of walls", () => {
    expect(SHIP_LAYOUT.stations.map((s) => s.task).sort()).toEqual(["", "S01", "S01", "S03", "T01", "T04", "T08", "T08", "T08", "T10", "T10"]);
    for (const st of SHIP_LAYOUT.stations) {
      expect(clear(st.level, ...st.pos), st.id).toBe(true);
      expect(spaceAt(SHIP_LAYOUT, st.level, ...st.pos), st.id).not.toBeNull();
    }
  });

  it("spawns are on the bridge and clear of walls", () => {
    expect(SHIP_LAYOUT.spawns.length).toBeGreaterThanOrEqual(10);
    for (const [x, z] of SHIP_LAYOUT.spawns) {
      expect(spaceAt(SHIP_LAYOUT, "deck", x, z)).toBe("bridge");
      expect(clear("deck", x, z)).toBe(true);
    }
  });

  it("every transition arrives clear of walls and outside any zone of the target level", () => {
    for (const t of SHIP_LAYOUT.transitions) {
      const [x, z] = t.arrive;
      expect(clear(t.to, x, z), t.id).toBe(true);
      expect(spaceAt(SHIP_LAYOUT, t.to, x, z), t.id).not.toBeNull();
      for (const o of SHIP_LAYOUT.transitions.filter((o) => o.from === t.to)) {
        expect(insideRect(o.rect, x, z), `${t.id} lands in ${o.id}`).toBe(false);
      }
    }
  });

  it("connects the 3 spaces as in RAW_REQUIREMENT §2", () => {
    const links = SHIP_LAYOUT.transitions.map((t) => {
      const [x0, z0, x1, z1] = t.rect;
      return `${spaceAt(SHIP_LAYOUT, t.from, (x0 + x1) / 2, (z0 + z1) / 2)}>${spaceAt(SHIP_LAYOUT, t.to, ...t.arrive)}`;
    });
    expect(links.sort()).toEqual(["bridge>hold", "deck>hold", "deck>hold", "hold>bridge", "hold>deck", "hold>deck"]);
  });

  it("the bridge doors let a player walk from deck to bridge", () => {
    let s: MoveState = { x: -11.25, z: -6.0, level: "deck", heading: 0 };
    s = run(s, 0, 1, 30, SHIP_LAYOUT);
    expect(spaceAt(SHIP_LAYOUT, s.level, s.x, s.z)).toBe("bridge");
  });

  it("walking onto the cargo hatch lowers you into the hold", () => {
    let s: MoveState = { x: 5, z: -4, level: "deck", heading: 0 };
    s = run(s, 0, 1, 20, SHIP_LAYOUT);
    expect(s.level).toBe("hold");
  });

  it("the pipe corridor admits one player (wider than 2r, narrower than 4r)", () => {
    const width = 4.4 - 3.2;
    expect(width).toBeGreaterThan(2 * r);
    expect(width).toBeLessThan(4 * r);
    let s: MoveState = { x: -26.2, z: 3.8, level: "hold", heading: 0 };
    s = run(s, 1, 0, 60, SHIP_LAYOUT);
    expect(s.x).toBeGreaterThan(-18);
  });
});
