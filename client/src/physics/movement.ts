import { GameConfig } from "../shared/gameConfig";
import { findLevel, insideRect, type Layout, type Wall } from "./layout";

/**
 * Shared 2D movement (RAW_REQUIREMENT §15 "Movement and collision").
 * M3 ports this function to Go line by line; keep it free of anything that could
 * differ between JS and Go (only + - * / sqrt, min/max, atan2, comparisons).
 */
export interface MoveState {
  x: number;
  z: number;
  level: string;
  /** Facing angle in radians, measured from +X toward +Z. */
  heading: number;
}

/** Desired movement in ship-local axes; magnitude 0..1 (longer vectors are clamped). */
export interface MoveInput {
  x: number;
  z: number;
}

const PUSH_PASSES = 3;

/**
 * Snaps to whole millimetres. Applied after every step on client and server so tiny
 * float differences can never accumulate (and snapshots carry exact integers).
 */
export function snapMm(v: number): number {
  return Math.floor(v * 1000 + 0.5) / 1000;
}

export function stepMovement(s: MoveState, input: MoveInput, dt: number, layout: Layout, speedScale = 1): MoveState {
  const mag = Math.sqrt(input.x * input.x + input.z * input.z);
  if (mag < GameConfig.stickDeadzone) return s;
  const speed = (mag < GameConfig.runThreshold ? GameConfig.walkSpeed : GameConfig.runSpeed) * speedScale;
  const dx = (input.x / mag) * speed * dt;
  const dz = (input.z / mag) * speed * dt;
  const heading = Math.atan2(dz, dx);

  const walls = findLevel(layout, s.level)?.walls ?? [];
  const r = layout.playerRadius;
  // Sub-step so one step never moves more than half the radius (no tunnelling).
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / (r * 0.5)));
  let x = s.x;
  let z = s.z;
  for (let i = 0; i < steps; i++) {
    x += dx / steps;
    z += dz / steps;
    [x, z] = pushOut(x, z, r, walls);
  }

  for (const t of layout.transitions) {
    if (t.from === s.level && insideRect(t.rect, x, z)) {
      return { x: snapMm(t.arrive[0]), z: snapMm(t.arrive[1]), level: t.to, heading };
    }
  }
  return { x: snapMm(x), z: snapMm(z), level: s.level, heading };
}

/** Pushes a circle out of every wall box it overlaps. */
function pushOut(x: number, z: number, r: number, walls: Wall[]): [number, number] {
  for (let pass = 0; pass < PUSH_PASSES; pass++) {
    let moved = false;
    for (const { box } of walls) {
      const [x0, z0, x1, z1] = box;
      const cx = Math.min(Math.max(x, x0), x1);
      const cz = Math.min(Math.max(z, z0), z1);
      const ox = x - cx;
      const oz = z - cz;
      const d2 = ox * ox + oz * oz;
      if (d2 >= r * r) continue;
      moved = true;
      if (d2 > 1e-12) {
        const d = Math.sqrt(d2);
        x = cx + (ox / d) * r;
        z = cz + (oz / d) * r;
      } else {
        // Centre is inside the box: leave by the nearest side.
        const left = x - x0;
        const right = x1 - x;
        const down = z - z0;
        const up = z1 - z;
        const m = Math.min(left, right, down, up);
        if (m === left) x = x0 - r;
        else if (m === right) x = x1 + r;
        else if (m === down) z = z0 - r;
        else z = z1 + r;
      }
    }
    if (!moved) break;
  }
  return [x, z];
}
