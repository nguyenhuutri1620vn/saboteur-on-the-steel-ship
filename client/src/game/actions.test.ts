import { describe, expect, it } from "vitest";
import { SHIP_LAYOUT } from "../physics/layout";
import { bellAvailable, fixStationAt, fixStations, killTarget, reportTarget, type ActionContext } from "./actions";

const base: ActionContext = {
  me: { x: 0, z: 0, level: "hold" },
  ghost: false,
  saboteur: true,
  others: [
    { slot: 1, name: "Bob", x: 1.2, z: 0, level: "hold", heading: 0, ghost: false },
    { slot: 2, name: "Cid", x: 0.5, z: 0, level: "hold", heading: 0, ghost: true },
    { slot: 3, name: "Dan", x: 0.3, z: 0, level: "deck", heading: 0, ghost: false },
  ],
  bodies: [{ slot: 4, x: 2.5, z: 0, level: "hold" }],
  bellUsed: false,
  meeting: false,
};

describe("context actions", () => {
  it("kill: nearest living player on my level, saboteurs only", () => {
    expect(killTarget(base)?.slot).toBe(1);
    expect(killTarget({ ...base, saboteur: false })).toBeNull();
    expect(killTarget({ ...base, ghost: true })).toBeNull();
    expect(killTarget({ ...base, meeting: true })).toBeNull();
    expect(killTarget({ ...base, me: { x: -1, z: 0, level: "hold" } })).toBeNull();
  });

  it("report: a body within 3 m, living players only", () => {
    expect(reportTarget(base)?.slot).toBe(4);
    expect(reportTarget({ ...base, ghost: true })).toBeNull();
    expect(reportTarget({ ...base, me: { x: -1, z: 0, level: "hold" } })).toBeNull();
  });

  it("bell: at the bell station, once", () => {
    const bell = SHIP_LAYOUT.stations.find((s) => s.id === "bell")!;
    const at = { ...base, me: { x: bell.pos[0], z: bell.pos[1], level: bell.level } };
    expect(bellAvailable(at, SHIP_LAYOUT)).toBe(true);
    expect(bellAvailable({ ...at, bellUsed: true }, SHIP_LAYOUT)).toBe(false);
    expect(bellAvailable({ ...at, ghost: true }, SHIP_LAYOUT)).toBe(false);
    expect(bellAvailable(base, SHIP_LAYOUT)).toBe(false);
  });
});

describe("sabotage fixes", () => {
  it("lists fix stations for active sabotages and finds the one I stand at", () => {
    expect(fixStations({ powerCut: false, boiler: null })).toEqual([]);
    const both = { powerCut: true, boiler: { endsInMs: 1, held: [] } };
    expect(fixStations(both)).toEqual(["breakers", "valve-a", "valve-b"]);
    const valve = SHIP_LAYOUT.stations.find((s) => s.id === "valve-b")!;
    const at = { ...base, me: { x: valve.pos[0], z: valve.pos[1], level: valve.level } };
    expect(fixStationAt(at, both, SHIP_LAYOUT)).toBe("valve-b");
    expect(fixStationAt(at, { powerCut: true, boiler: null }, SHIP_LAYOUT)).toBeNull();
    expect(fixStationAt({ ...at, ghost: true }, both, SHIP_LAYOUT)).toBeNull();
  });
});
