import { describe, expect, it } from "vitest";
import { SHIP_LAYOUT } from "../physics/layout";
import { fixStations, levelViewBox, mapMarkers } from "./shipMap";

const calm = { powerCut: false, boiler: null };

describe("levelViewBox", () => {
  it("covers every wall of the level with a margin", () => {
    for (const level of SHIP_LAYOUT.levels) {
      const [x, z, w, h] = levelViewBox(SHIP_LAYOUT, level.id);
      for (const wall of level.walls) {
        expect(wall.box[0]).toBeGreaterThan(x);
        expect(wall.box[1]).toBeGreaterThan(z);
        expect(wall.box[2]).toBeLessThan(x + w);
        expect(wall.box[3]).toBeLessThan(z + h);
      }
    }
  });
});

describe("mapMarkers", () => {
  it("shows only the doable task stations, the bell and the exits", () => {
    const m = mapMarkers(SHIP_LAYOUT, ["furnace", "crate-b"], calm);
    expect(m.filter((x) => x.kind === "task").map((x) => x.id)).toEqual(["furnace", "crate-b"]);
    expect(m.filter((x) => x.kind === "bell").map((x) => x.id)).toEqual(["bell"]);
    expect(m.filter((x) => x.kind === "exit")).toHaveLength(SHIP_LAYOUT.transitions.length);
    expect(m.some((x) => x.kind === "fix")).toBe(false);
  });

  it("places markers on the station's level and position", () => {
    const crate = mapMarkers(SHIP_LAYOUT, ["crate-a"], calm).find((x) => x.id === "crate-a")!;
    expect(crate).toMatchObject({ level: "hold", x: 15.25, z: -4.0 });
  });

  it("marks repair stations only while their sabotage is active", () => {
    expect(fixStations(SHIP_LAYOUT, calm)).toEqual([]);
    expect(fixStations(SHIP_LAYOUT, { powerCut: true, boiler: null })).toEqual(["breakers"]);
    expect(fixStations(SHIP_LAYOUT, { powerCut: false, boiler: { endsInMs: 1000, held: [] } })).toEqual([
      "valve-a",
      "valve-b",
    ]);
    const m = mapMarkers(SHIP_LAYOUT, [], { powerCut: true, boiler: null });
    expect(m.filter((x) => x.kind === "fix").map((x) => x.id)).toEqual(["breakers"]);
  });
});
