import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SHIP_LAYOUT } from "../physics/layout";
import { createShipView } from "./shipView";

/** Draw calls and triangles if everything in the group were on screen at once. */
function cost(group: THREE.Object3D) {
  let calls = 0;
  let triangles = 0;
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const g = o.geometry as THREE.BufferGeometry;
    const tris = (g.index ? g.index.count : g.getAttribute("position").count) / 3;
    const count = o instanceof THREE.InstancedMesh ? o.count : 1;
    calls += 1;
    triangles += tris * count;
  });
  return { calls, triangles };
}

describe("shipView", () => {
  it("stays inside the ship budget (plan: ≤ 60 draw calls, ≤ 60k triangles)", () => {
    const ship = createShipView(SHIP_LAYOUT);
    const { calls, triangles } = cost(ship.group);
    expect(calls).toBeLessThanOrEqual(60);
    expect(triangles).toBeLessThanOrEqual(60_000);
    ship.dispose();
  });

  it("keeps every wall box in the camera collision", () => {
    const ship = createShipView(SHIP_LAYOUT);
    const ray = new THREE.Raycaster();
    for (const level of SHIP_LAYOUT.levels) {
      for (const w of level.walls) {
        const [x0, z0, x1, z1] = w.box;
        // Shoot down onto the middle of each box from above it.
        ray.set(new THREE.Vector3((x0 + x1) / 2, level.floorY + w.h + 1, (z0 + z1) / 2), new THREE.Vector3(0, -1, 0));
        ray.far = 1.5;
        const hits = ray.intersectObjects(ship.collidables, false);
        expect(hits.length, `${level.id} ${w.kind} ${w.box.join(",")}`).toBeGreaterThan(0);
      }
    }
    ship.dispose();
  });

  it("turns the lamps off during a power cut (the furnace keeps glowing)", () => {
    const ship = createShipView(SHIP_LAYOUT);
    const glowing = () => {
      let n = 0;
      ship.group.traverse((o) => {
        if (o instanceof THREE.Mesh && o.visible && o.material instanceof THREE.MeshBasicMaterial) n++;
      });
      return n;
    };
    const on = glowing();
    ship.setLamps(false);
    expect(glowing()).toBe(on - 1);
    ship.setLamps(true);
    expect(glowing()).toBe(on);
    ship.dispose();
  });
});
