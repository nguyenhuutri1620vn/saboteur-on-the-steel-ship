import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Layout, Rect } from "../physics/layout";

/** Blockout palette (RAW_REQUIREMENT §1: brass, dark steel, orange, teal). */
const KIND_COLORS: Record<string, number> = {
  rail: 0x8a6a3c,
  wall: 0x4a5a60,
  machine: 0xb08d57,
  table: 0x6b4a2b,
  mast: 0x5a4632,
  crate: 0xa0703a,
  shelf: 0x6e5a40,
};
const TRANSITION_COLORS: Record<string, number> = { hatch: 0x2a1d12, ladder: 0xd9a441, stairs: 0x3a8c8c };
const SPACE_FLOOR: Record<string, number> = { deck: 0x7a5c3e, bridge: 0x39474c, hold: 0x2b2a26 };

/** Height of the bridge ceiling above the deck. */
const BRIDGE_ROOF_Y = 3.0;
/** Underside of the deck plate, seen from the hold as its ceiling. */
const DECK_THICKNESS = 0.2;

export interface ShipView {
  group: THREE.Group;
  /** Meshes the camera ray must not pass through. */
  collidables: THREE.Object3D[];
  dispose(): void;
}

function boxGeometry([x0, z0, x1, z1]: Rect, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

/**
 * Builds blockout meshes from the layout. Boxes of the same kind are merged into one
 * mesh, so the whole ship costs a couple of dozen draw calls.
 */
export function createShipView(layout: Layout): ShipView {
  const group = new THREE.Group();
  const collidables: THREE.Object3D[] = [];
  const disposables: { dispose(): void }[] = [];
  const materials = new Map<number, THREE.Material>();
  const material = (color: number, side: THREE.Side = THREE.FrontSide) => {
    const key = color * 4 + side;
    let m = materials.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color, side });
      materials.set(key, m);
      disposables.push(m);
    }
    return m;
  };
  const addMerged = (geoms: THREE.BufferGeometry[], color: number, collide: boolean) => {
    if (geoms.length === 0) return;
    const merged = mergeGeometries(geoms);
    geoms.forEach((g) => g.dispose());
    disposables.push(merged);
    const mesh = new THREE.Mesh(merged, material(color));
    group.add(mesh);
    if (collide) collidables.push(mesh);
  };

  const floorY = (level: string) => layout.levels.find((l) => l.id === level)?.floorY ?? 0;

  // Walls, grouped by kind across levels.
  const byKind = new Map<string, THREE.BufferGeometry[]>();
  for (const level of layout.levels) {
    for (const w of level.walls) {
      const list = byKind.get(w.kind) ?? [];
      list.push(boxGeometry(w.box, level.floorY, level.floorY + w.h));
      byKind.set(w.kind, list);
    }
  }
  for (const [kind, geoms] of byKind) addMerged(geoms, KIND_COLORS[kind] ?? 0x777777, true);

  // Floors. The deck plate is a solid slab: its underside is the hold ceiling.
  for (const s of layout.spaces) {
    const y = floorY(s.level);
    if (s.id === "deck") {
      addMerged([boxGeometry(s.rect, y - DECK_THICKNESS, y)], SPACE_FLOOR.deck!, true);
    } else {
      addMerged([boxGeometry(s.rect, y - 0.05, y + 0.01)], SPACE_FLOOR[s.id] ?? 0x333333, false);
    }
  }

  // Bridge roof: a plane facing down, so it is a ceiling from inside but invisible from above.
  const bridge = layout.spaces.find((s) => s.id === "bridge");
  if (bridge) {
    const [x0, z0, x1, z1] = bridge.rect;
    const roof = new THREE.PlaneGeometry(x1 - x0 + 0.6, z1 - z0 + 0.6);
    roof.rotateX(Math.PI / 2);
    roof.translate((x0 + x1) / 2, floorY(bridge.level) + BRIDGE_ROOF_Y, (z0 + z1) / 2);
    disposables.push(roof);
    const mesh = new THREE.Mesh(roof, material(0x2f3b40));
    group.add(mesh);
    collidables.push(mesh);
  }

  // Transition pads (hatch, ladders, stairs).
  const pads = new Map<string, THREE.BufferGeometry[]>();
  for (const t of layout.transitions) {
    const y = floorY(t.from);
    const list = pads.get(t.kind) ?? [];
    list.push(boxGeometry(t.rect, y + 0.01, y + 0.04));
    pads.set(t.kind, list);
  }
  for (const [kind, geoms] of pads) addMerged(geoms, TRANSITION_COLORS[kind] ?? 0xffffff, false);

  // Hull and sea. The sea has a hole the size of the hull so it never shows inside the hold.
  const deck = layout.spaces.find((s) => s.id === "deck");
  if (deck) {
    const [x0, z0, x1, z1] = deck.rect;
    const m = 0.5;
    addMerged([boxGeometry([x0 - m, z0 - m, x1 + m, z1 + m], -5, -DECK_THICKNESS - 0.01)], 0x5b2a22, false);
    const shape = new THREE.Shape()
      .moveTo(-400, -400)
      .lineTo(400, -400)
      .lineTo(400, 400)
      .lineTo(-400, 400)
      .closePath();
    shape.holes.push(
      new THREE.Path()
        .moveTo(x0 - m, z0 - m)
        .lineTo(x0 - m, z1 + m)
        .lineTo(x1 + m, z1 + m)
        .lineTo(x1 + m, z0 - m)
        .closePath(),
    );
    const sea = new THREE.ShapeGeometry(shape);
    // Shape is in XY; lay it flat so shape Y becomes world Z, facing up.
    sea.rotateX(Math.PI / 2);
    sea.translate(0, -2.5, 0);
    disposables.push(sea);
    group.add(new THREE.Mesh(sea, material(0x1f4f5c, THREE.DoubleSide)));
  }

  return {
    group,
    collidables,
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
