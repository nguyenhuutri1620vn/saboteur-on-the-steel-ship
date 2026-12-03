import layoutJson from "../shared/shipLayout.json";

/** [minX, minZ, maxX, maxZ] in ship-local metres. */
export type Rect = [number, number, number, number];
export type SpaceId = "deck" | "bridge" | "hold";

export interface Wall {
  box: Rect;
  /** Visual height in metres. */
  h: number;
  kind: string;
}

export interface Level {
  id: string;
  floorY: number;
  walls: Wall[];
}

export interface Space {
  id: SpaceId;
  level: string;
  rect: Rect;
}

export interface Transition {
  id: string;
  kind: string;
  from: string;
  rect: Rect;
  to: string;
  arrive: [number, number];
}

/** A place where a task (step) is done. */
export interface Station {
  id: string;
  task: string;
  level: string;
  pos: [number, number];
}

/** Visual-only box (no collision), e.g. the funnel on the bridge roof. */
export interface Decor {
  box: Rect;
  y0: number;
  h: number;
  kind: string;
}

export interface Layout {
  version: number;
  playerRadius: number;
  stationRadius: number;
  stations: Station[];
  decor: Decor[];
  levels: Level[];
  spaces: Space[];
  transitions: Transition[];
  spawns: [number, number][];
}

export const SHIP_LAYOUT = layoutJson as Layout;

export function insideRect([x0, z0, x1, z1]: Rect, x: number, z: number): boolean {
  return x >= x0 && x <= x1 && z >= z0 && z <= z1;
}

/** The space at a point, first match in `layout.spaces` order (so the bridge wins over the deck). */
export function spaceAt(layout: Layout, level: string, x: number, z: number): SpaceId | null {
  for (const s of layout.spaces) {
    if (s.level === level && insideRect(s.rect, x, z)) return s.id;
  }
  return null;
}

export function findLevel(layout: Layout, id: string): Level | undefined {
  return layout.levels.find((l) => l.id === id);
}
