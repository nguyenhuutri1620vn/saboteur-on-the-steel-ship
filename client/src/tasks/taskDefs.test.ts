import { describe, expect, it } from "vitest";
import { SHIP_LAYOUT } from "../physics/layout";
import { TASKS, completeLocally, emptyTaskState, isDoable, nearestDoable, taskLines } from "./taskDefs";

describe("task definitions", () => {
  it("every step is a layout station of that task", () => {
    for (const t of TASKS) {
      for (const s of t.steps) {
        expect(SHIP_LAYOUT.stations.find((st) => st.id === s)?.task).toBe(t.id);
      }
    }
  });

  it("ordered steps need the previous one", () => {
    const s = emptyTaskState();
    expect(isDoable(s, "bow-turret")).toBe(false);
    const carrying = completeLocally(s, "ammo-store");
    expect(carrying.carrying).toBe(true);
    expect(isDoable(carrying, "ammo-store")).toBe(false);
    expect(isDoable(carrying, "bow-turret")).toBe(true);
    expect(completeLocally(carrying, "bow-turret").carrying).toBe(false);
  });

  it("unordered steps in any order, lines show progress", () => {
    const s = completeLocally(emptyTaskState(), "crate-c");
    expect(isDoable(s, "crate-a")).toBe(true);
    expect(taskLines(s).find((l) => l.id === "T08")?.label).toBe("Check the cargo (1/3)");
    const all = ["crate-a", "crate-b"].reduce(completeLocally, s);
    expect(taskLines(all).find((l) => l.id === "T08")).toEqual({ id: "T08", label: "Check the cargo", done: true });
  });

  it("finds the nearest doable station within the radius on the same level", () => {
    const furnace = SHIP_LAYOUT.stations.find((s) => s.id === "furnace")!;
    const me = { x: furnace.pos[0] + 1, z: furnace.pos[1], level: furnace.level };
    expect(nearestDoable(emptyTaskState(), SHIP_LAYOUT, me)?.id).toBe("furnace");
    expect(nearestDoable(emptyTaskState(), SHIP_LAYOUT, { ...me, level: "hold" })).toBeNull();
    expect(nearestDoable(emptyTaskState(), SHIP_LAYOUT, { ...me, x: furnace.pos[0] + 3 })).toBeNull();
    expect(nearestDoable(completeLocally(emptyTaskState(), "furnace"), SHIP_LAYOUT, me)).toBeNull();
  });
});
