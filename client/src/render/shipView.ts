import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Layout, Rect, Wall } from "../physics/layout";

/**
 * Gritty steampunk ship, built in code from the shared layout (plan:
 * docs/superpowers/plans/2026-12-10-steampunk-art.md). The layout and collision are
 * unchanged: every wall box still exists as a hidden mesh for the camera raycast, and
 * the detail drawn around it is visual only.
 *
 * Draw calls stay low: all matte parts are one merged mesh with vertex colours, all
 * brass/copper parts another, lamps and the furnace glow one each, rivets and rail posts
 * one InstancedMesh each.
 */

const C = {
  steel: 0x4b585c,
  steelDark: 0x2c3336,
  steelCap: 0x3a4549,
  rust: 0x4e3a2e,
  iron: 0x2f3437,
  machine: 0x44514a,
  machineDark: 0x2e3732,
  wood: 0x7a5c3e,
  woodDark: 0x5a3c22,
  crate: 0x9c6c38,
  crateBand: 0x4e3420,
  parchment: 0xa8946a,
  bridgeTile: 0x39474c,
  holdTile: 0x2d2b27,
  hullRed: 0x5e241c,
  hullBlack: 0x1c1d1f,
  brass: 0xc9a05a,
  copper: 0xb87333,
  gaugeFace: 0xe8e0c8,
  lamp: 0xffc873,
  furnace: 0xff7a1a,
  hatch: 0x1a120b,
  ladder: 0xd9a441,
  stairs: 0x3a8c8c,
  sea: 0x1f4f5c,
  roof: 0x2f3b40,
};

/** Height of the bridge ceiling above the deck. */
const BRIDGE_ROOF_Y = 3.0;
/** Underside of the deck plate, seen from the hold as its ceiling. */
const DECK_THICKNESS = 0.2;
const RIVET_SPACING = 0.5;
const LAMP_SPACING = 6;

export interface ShipView {
  group: THREE.Group;
  /** Meshes the camera ray must not pass through (hidden collision boxes). */
  collidables: THREE.Object3D[];
  /** Power cut (R6): interior lamps go out. */
  setLamps(on: boolean): void;
  /** Furnace flicker. */
  update(nowMs: number): void;
  dispose(): void;
}

/** Deterministic pseudo-random numbers, so the ship looks the same for everyone. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boxGeometry([x0, z0, x1, z1]: Rect, y0: number, y1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

/** Collects coloured geometries and merges them into one mesh. */
class Batch {
  private parts: THREE.BufferGeometry[] = [];
  private readonly color = new THREE.Color();
  private readonly hsl = { h: 0, s: 0, l: 0 };
  constructor(private readonly rand: () => number) {}

  /** Adds `g` in `hex`, randomly lightened/darkened by up to ±jitter. */
  add(g: THREE.BufferGeometry, hex: number, jitter = 0): void {
    const geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    geo.deleteAttribute("uv");
    this.color.setHex(hex);
    if (jitter) {
      // Jitter in sRGB (what the eye sees); in linear space dark colours would clamp to black.
      this.color.getHSL(this.hsl, THREE.SRGBColorSpace);
      const l = THREE.MathUtils.clamp(this.hsl.l + (this.rand() * 2 - 1) * jitter, 0, 1);
      this.color.setHSL(this.hsl.h, this.hsl.s, l, THREE.SRGBColorSpace);
    }
    const n = geo.getAttribute("position").count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([this.color.r, this.color.g, this.color.b], i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.parts.push(geo);
  }

  box(rect: Rect, y0: number, y1: number, hex: number, jitter = 0): void {
    this.add(boxGeometry(rect, y0, y1), hex, jitter);
  }

  cyl(x: number, z: number, y0: number, y1: number, rTop: number, rBot: number, hex: number, radial = 10, jitter = 0): void {
    const g = new THREE.CylinderGeometry(rTop, rBot, y1 - y0, radial, 1, false);
    g.translate(x, (y0 + y1) / 2, z);
    this.add(g, hex, jitter);
  }

  build(): THREE.BufferGeometry | null {
    if (this.parts.length === 0) return null;
    const merged = mergeGeometries(this.parts);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return merged;
  }
}

interface Face {
  /** Outward normal along X or Z. */
  nx: number;
  nz: number;
  /** Face centre and the axis it runs along. */
  cx: number;
  cz: number;
  length: number;
}

function facesOf([x0, z0, x1, z1]: Rect): Face[] {
  return [
    { nx: 0, nz: -1, cx: (x0 + x1) / 2, cz: z0, length: x1 - x0 },
    { nx: 0, nz: 1, cx: (x0 + x1) / 2, cz: z1, length: x1 - x0 },
    { nx: -1, nz: 0, cx: x0, cz: (z0 + z1) / 2, length: z1 - z0 },
    { nx: 1, nz: 0, cx: x1, cz: (z0 + z1) / 2, length: z1 - z0 },
  ];
}

/** Point `t` metres along a face (from its centre), pushed `out` metres off it. */
function facePoint(f: Face, t: number, out: number): [number, number] {
  return [f.cx + (f.nz !== 0 ? t : 0) + f.nx * out, f.cz + (f.nx !== 0 ? t : 0) + f.nz * out];
}

/** A thin box lying on a face: `w` wide along the face, `d` thick off it. */
function faceRect(f: Face, t: number, w: number, out: number, d: number): Rect {
  const [px, pz] = facePoint(f, t, out + d / 2);
  const hx = f.nz !== 0 ? w / 2 : d / 2;
  const hz = f.nx !== 0 ? w / 2 : d / 2;
  return [px - hx, pz - hz, px + hx, pz + hz];
}

const inside = ([x0, z0, x1, z1]: Rect, x: number, z: number) => x > x0 && x < x1 && z > z0 && z < z1;

export function createShipView(layout: Layout): ShipView {
  const group = new THREE.Group();
  const collidables: THREE.Object3D[] = [];
  const disposables: { dispose(): void }[] = [];
  const rand = rng(1907);
  const matte = new Batch(rand);
  const shiny = new Batch(rand);
  const lamps = new Batch(rand);
  const glow = new Batch(rand);
  const rivets: THREE.Matrix4[] = [];
  const posts: THREE.Matrix4[] = [];
  const m4 = (x: number, y: number, z: number, sy = 1) => new THREE.Matrix4().makeScale(1, sy, 1).setPosition(x, y, z);

  const floorY = (level: string) => layout.levels.find((l) => l.id === level)?.floorY ?? 0;
  const furnace = layout.stations.find((s) => s.id === "furnace");
  const spacesOn = (level: string) => layout.spaces.filter((s) => s.level === level);
  /** Open floor (inside a space, not inside any wall) at this point? */
  const open = (level: string, walls: Wall[], x: number, z: number) =>
    spacesOn(level).some((s) => inside(s.rect, x, z)) && !walls.some((w) => inside(w.box, x, z));

  const rivetRow = (f: Face, y: number, margin = 0.2) => {
    const n = Math.floor((f.length - 2 * margin) / RIVET_SPACING);
    for (let i = 0; i <= n; i++) {
      const t = -f.length / 2 + margin + i * RIVET_SPACING;
      const [x, z] = facePoint(f, t, 0.01);
      rivets.push(m4(x, y, z));
    }
  };

  /** A brass pressure gauge on a face. */
  const gauge = (f: Face, t: number, y: number) => {
    const [x, z] = facePoint(f, t, 0.03);
    const rim = new THREE.CylinderGeometry(0.16, 0.16, 0.06, 12);
    rim.rotateX(Math.PI / 2);
    if (f.nx !== 0) rim.rotateY(Math.PI / 2);
    rim.translate(x, y, z);
    shiny.add(rim, C.brass);
    const [fx, fz] = facePoint(f, t, 0.065);
    const face = new THREE.CylinderGeometry(0.12, 0.12, 0.01, 12);
    face.rotateX(Math.PI / 2);
    if (f.nx !== 0) face.rotateY(Math.PI / 2);
    face.translate(fx, y, fz);
    matte.add(face, C.gaugeFace);
    matte.box(faceRect(f, t + 0.03, 0.02, 0.07, 0.01), y - 0.01, y + 0.09, 0x1a1a1a);
  };

  const steelWall = (level: string, walls: Wall[], w: Wall, y0: number) => {
    const y1 = y0 + w.h;
    matte.box(w.box, y0, y1, C.steel, 0.02);
    for (const f of facesOf(w.box)) {
      if (f.length < 0.5) continue;
      const faceOpen = (() => {
        const [x, z] = facePoint(f, 0, 0.4);
        return open(level, walls, x, z);
      })();
      if (!faceOpen) continue;
      // Base trim and top cap.
      matte.box(faceRect(f, 0, f.length, 0, 0.04), y0, y0 + 0.22, C.steelDark);
      matte.box(faceRect(f, 0, f.length, 0, 0.03), y1 - 0.09, y1, C.steelCap);
      // Plate seams, rust streaks, rivet rows.
      const panels = Math.max(1, Math.round(f.length / 1.6));
      for (let i = 1; i < panels; i++) {
        const t = -f.length / 2 + (i * f.length) / panels;
        matte.box(faceRect(f, t, 0.05, 0, 0.02), y0 + 0.22, y1 - 0.09, C.steelDark, 0.03);
        for (const y of [y0 + 0.4, y0 + 0.4 + (y1 - y0 - 0.6) / 2, y1 - 0.2]) {
          const [x, z] = facePoint(f, t - 0.08, 0.01);
          rivets.push(m4(x, y, z));
          const [x2, z2] = facePoint(f, t + 0.08, 0.01);
          rivets.push(m4(x2, y, z2));
        }
      }
      for (let i = 0; i < panels; i++) {
        if (rand() > 0.35) continue;
        const t = -f.length / 2 + ((i + 0.2 + rand() * 0.6) * f.length) / panels;
        // Rust stain running down from a seam or the top cap.
        const len = 0.3 + rand() * (w.h * 0.3);
        matte.box(faceRect(f, t, 0.25 + rand() * 0.35, 0, 0.004), y1 - 0.1 - len, y1 - 0.1, C.rust, 0.04);
        matte.box(faceRect(f, t, 0.1 + rand() * 0.1, 0, 0.006), y1 - 0.1 - len * 1.4, y1 - 0.1 - len, C.rust, 0.04);
      }
      if (w.h >= 2) {
        rivetRow(f, y0 + 0.3);
        rivetRow(f, y1 - 0.16);
      }
      // Wall lamps on tall walls facing an open space.
      if (w.h >= 2.9 && f.length >= 3) {
        const n = Math.max(1, Math.floor(f.length / LAMP_SPACING));
        for (let i = 0; i < n; i++) {
          const t = -f.length / 2 + ((i + 0.5) * f.length) / n;
          const y = y1 - 0.55;
          shiny.box(faceRect(f, t, 0.16, 0, 0.12), y - 0.14, y + 0.16, C.brass);
          lamps.box(faceRect(f, t, 0.12, 0.12, 0.1), y - 0.1, y + 0.1, C.lamp);
        }
      }
    }
  };

  const rail = (w: Wall, y0: number) => {
    const [x0, z0, x1, z1] = w.box;
    const alongX = x1 - x0 >= z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const L = alongX ? x1 - x0 : z1 - z0;
    const bar = (t: number): Rect =>
      alongX ? [x0, cz - t / 2, x1, cz + t / 2] : [cx - t / 2, z0, cx + t / 2, z1];
    shiny.add(boxGeometry(bar(0.1), y0 + w.h - 0.07, y0 + w.h), C.brass);
    matte.box(bar(0.05), y0 + 0.55, y0 + 0.6, C.iron);
    matte.box(bar(0.12), y0, y0 + 0.14, C.woodDark, 0.03);
    const n = Math.max(1, Math.round(L / 1.2));
    for (let i = 0; i <= n; i++) {
      const t = (alongX ? x0 : z0) + (i * L) / n;
      posts.push(m4(alongX ? t : cx, y0 + w.h / 2, alongX ? cz : t, w.h));
    }
  };

  const machine = (level: string, walls: Wall[], w: Wall, y0: number) => {
    const [x0, z0, x1, z1] = w.box;
    const lx = x1 - x0;
    const lz = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const y1 = y0 + w.h;
    const faces = facesOf(w.box).filter((f) => {
      const [x, z] = facePoint(f, 0, 0.4);
      return open(level, walls, x, z);
    });
    // Front face: towards the furnace station if close, otherwise the biggest open face.
    let front = faces.sort((a, b) => b.length - a.length)[0] ?? facesOf(w.box)[0]!;
    const nearFurnace = furnace && furnace.level === level && Math.hypot(furnace.pos[0] - cx, furnace.pos[1] - cz) < 4;
    if (nearFurnace) {
      front = facesOf(w.box).reduce((best, f) =>
        Math.hypot(f.cx - furnace.pos[0], f.cz - furnace.pos[1]) < Math.hypot(best.cx - furnace.pos[0], best.cz - furnace.pos[1]) ? f : best,
      );
    }
    if (lx * lz >= 8 && w.h >= 2) {
      // Boiler: plinth, riveted horizontal drum with brass hoops, firebox with a glowing door.
      matte.box(w.box, y0, y0 + 0.3, C.steelDark);
      const alongX = lx >= lz;
      const r = Math.min(Math.min(lx, lz) / 2 - 0.05, (w.h - 0.35) / 2);
      const len = (alongX ? lx : lz) - 0.2;
      const drum = new THREE.CylinderGeometry(r, r, len, 14);
      drum.rotateZ(Math.PI / 2);
      if (!alongX) drum.rotateY(Math.PI / 2);
      drum.translate(cx, y0 + 0.3 + r, cz);
      matte.add(drum, C.iron, 0.02);
      for (let i = 0; i < 4; i++) {
        const hoop = new THREE.CylinderGeometry(r + 0.04, r + 0.04, 0.1, 14);
        hoop.rotateZ(Math.PI / 2);
        if (!alongX) hoop.rotateY(Math.PI / 2);
        const t = -len / 2 + 0.25 + (i * (len - 0.5)) / 3;
        hoop.translate(cx + (alongX ? t : 0), y0 + 0.3 + r, cz + (alongX ? 0 : t));
        shiny.add(hoop, C.brass);
      }
      // Firebox on the front with the furnace door.
      const fy = y0 + 0.3;
      matte.box(faceRect(front, 0, Math.min(front.length - 0.4, 1.4), 0, 0.3), fy, fy + 1.1, C.steelDark, 0.02);
      glow.box(faceRect(front, 0, 0.6, 0.3, 0.02), fy + 0.25, fy + 0.75, C.furnace);
      shiny.box(faceRect(front, 0, 0.75, 0.3, 0.015), fy + 0.18, fy + 0.25, C.brass);
      shiny.box(faceRect(front, 0, 0.75, 0.3, 0.015), fy + 0.75, fy + 0.82, C.brass);
      gauge(front, front.length / 2 - 0.35, fy + 1.45);
      // Steam pipes up to the roof.
      for (const s of [-1, 1]) {
        const px = cx + (alongX ? s * len * 0.3 : 0);
        const pz = cz + (alongX ? 0 : s * len * 0.3);
        shiny.cyl(px, pz, y0 + 0.3 + 2 * r - 0.1, y0 + 3, 0.09, 0.09, C.copper, 8);
      }
      return;
    }
    if (lx * lz < 3 && w.h >= 2) {
      // Ventilator cowl: trunk, flared mouth, dark opening.
      const r = Math.min(lx, lz) / 2 - 0.1;
      matte.cyl(cx, cz, y0, y1 - 0.6, r * 0.7, r * 0.8, C.machine, 10, 0.03);
      const mouth = new THREE.CylinderGeometry(r, r * 0.7, 0.7, 10, 1, true);
      mouth.rotateX(Math.PI / 2.6);
      mouth.translate(cx, y1 - 0.35, cz);
      matte.add(mouth, C.machine);
      const hole = new THREE.CircleGeometry(r * 0.9, 10);
      hole.rotateX(-Math.PI / 2 + Math.PI / 2.6);
      hole.translate(cx, y1 - 0.15, cz + 0.2);
      matte.add(hole, 0x0c0c0c);
      shiny.cyl(cx, cz, y0 + 0.2, y0 + 0.3, r * 0.85, r * 0.85, C.brass);
      return;
    }
    // Machinery cabinet: body, darker lid, brass band, gauge, louvres, pipes on top.
    matte.box([x0 + 0.04, z0 + 0.04, x1 - 0.04, z1 - 0.04], y0, y1 - 0.08, C.machine, 0.04);
    matte.box(w.box, y1 - 0.08, y1, C.machineDark);
    matte.box(w.box, y0, y0 + 0.12, C.steelDark);
    shiny.box([x0 + 0.02, z0 + 0.02, x1 - 0.02, z1 - 0.02], y0 + w.h * 0.72, y0 + w.h * 0.72 + 0.05, C.brass);
    for (const f of faces) {
      if (f.length < 0.8) continue;
      for (let i = 0; i < 3; i++) {
        const y = y0 + 0.3 + i * 0.12;
        matte.box(faceRect(f, -f.length * 0.2, Math.min(0.6, f.length * 0.4), 0, 0.02), y, y + 0.05, C.machineDark);
      }
    }
    if (front.length >= 0.8 && w.h >= 1) gauge(front, front.length * 0.2, y0 + Math.min(w.h - 0.3, 1.2));
    const pipes = lx * lz > 1.5 ? 2 : 1;
    for (let i = 0; i < pipes; i++) {
      const px = x0 + lx * (0.3 + 0.4 * i);
      const pz = z0 + lz * (0.35 + 0.3 * i);
      shiny.cyl(px, pz, y1, y1 + 0.5 + i * 0.3, 0.07, 0.07, C.copper, 8);
      shiny.cyl(px, pz, y1 + 0.5 + i * 0.3, y1 + 0.58 + i * 0.3, 0.11, 0.11, C.brass, 8);
    }
    if (nearFurnace) glow.box(faceRect(front, 0, 0.5, 0, 0.02), y0 + 0.3, y0 + 0.7, C.furnace);
  };

  const crate = (w: Wall, y0: number) => {
    const [x0, z0, x1, z1] = w.box;
    const alongX = x1 - x0 >= z1 - z0;
    const L = alongX ? x1 - x0 : z1 - z0;
    const n = Math.max(1, Math.round(L / 1.25));
    for (let i = 0; i < n; i++) {
      const a = (alongX ? x0 : z0) + (i * L) / n;
      const b = (alongX ? x0 : z0) + ((i + 1) * L) / n;
      const r: Rect = alongX ? [a + 0.02, z0, b - 0.02, z1] : [x0, a + 0.02, x1, b - 0.02];
      const top = y0 + w.h * (n > 1 && i % 2 === 1 ? 0.92 : 1);
      matte.box(r, y0, top, C.crate, 0.06);
      // Dark frame: bands at top and bottom, corner posts.
      const g = 0.03;
      const out: Rect = [r[0] - g, r[1] - g, r[2] + g, r[3] + g];
      matte.box(out, y0, y0 + 0.1, C.crateBand);
      matte.box(out, top - 0.1, top, C.crateBand);
      for (const [cx, cz] of [
        [r[0], r[1]],
        [r[2], r[1]],
        [r[0], r[3]],
        [r[2], r[3]],
      ] as const) {
        matte.box([cx - 0.06, cz - 0.06, cx + 0.06, cz + 0.06], y0, top, C.crateBand);
      }
      if (rand() < 0.5) shiny.box([out[0] + 0.1, out[1], out[0] + 0.2, out[3]], y0 + 0.1, top - 0.1, C.iron);
    }
  };

  const shelf = (w: Wall, y0: number) => {
    const [x0, z0, x1, z1] = w.box;
    const alongX = x1 - x0 >= z1 - z0;
    const L = alongX ? x1 - x0 : z1 - z0;
    const boards = [0.12, w.h * 0.45, w.h * 0.85];
    for (const by of boards) matte.box(w.box, y0 + by, y0 + by + 0.06, C.woodDark, 0.04);
    const n = Math.max(1, Math.round(L / 1.5));
    for (let i = 0; i <= n; i++) {
      const t = (alongX ? x0 : z0) + (i * L) / n;
      for (const side of [0, 1]) {
        const s = alongX ? (side ? z1 - 0.05 : z0 + 0.05) : side ? x1 - 0.05 : x0 + 0.05;
        const px = alongX ? t : s;
        const pz = alongX ? s : t;
        matte.box([px - 0.04, pz - 0.04, px + 0.04, pz + 0.04], y0, y0 + w.h, C.iron);
      }
    }
    // Cargo on the boards: small crates and barrels.
    for (const by of boards) {
      let t = 0.25;
      while (t < L - 0.5) {
        const size = 0.3 + rand() * 0.3;
        const c = (alongX ? x0 : z0) + t + size / 2;
        const mid = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
        const px = alongX ? c : mid;
        const pz = alongX ? mid : c;
        const top = y0 + by + 0.06;
        if (top + size < y0 + w.h - 0.02 || by === boards[2]) {
          if (rand() < 0.4) matte.cyl(px, pz, top, top + size * 1.1, size * 0.4, size * 0.4, C.woodDark, 8, 0.05);
          else if (rand() < 0.85) matte.box([px - size / 2, pz - size / 2, px + size / 2, pz + size / 2], top, top + size, C.crate, 0.08);
        }
        t += size + 0.1 + rand() * 0.4;
      }
    }
  };

  const table = (w: Wall, y0: number) => {
    const [x0, z0, x1, z1] = w.box;
    const y1 = y0 + w.h;
    matte.box(w.box, y1 - 0.08, y1, C.woodDark, 0.02);
    for (const [px, pz] of [
      [x0 + 0.1, z0 + 0.1],
      [x1 - 0.1, z0 + 0.1],
      [x0 + 0.1, z1 - 0.1],
      [x1 - 0.1, z1 - 0.1],
    ] as const) {
      matte.box([px - 0.06, pz - 0.06, px + 0.06, pz + 0.06], y0, y1 - 0.08, C.woodDark);
    }
    // Sea chart and brass dividers.
    matte.box([x0 + 0.3, z0 + 0.25, x1 - 0.5, z1 - 0.25], y1, y1 + 0.01, C.parchment, 0.02);
    shiny.box([x1 - 0.4, z0 + 0.4, x1 - 0.2, z0 + 0.6], y1, y1 + 0.25, C.brass);
  };

  const mast = (w: Wall, y0: number) => {
    const [x0, z0, x1, z1] = w.box;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const r = Math.min(x1 - x0, z1 - z0) / 2;
    const y1 = y0 + w.h;
    matte.cyl(cx, cz, y0, y1, r * 0.6, r, C.wood, 10, 0.02);
    for (let y = y0 + 0.8; y < y1 - 0.5; y += 1.6) matte.cyl(cx, cz, y, y + 0.1, r * 0.95, r * 0.95, C.iron, 10);
    // Crow's nest platform and a yard.
    matte.cyl(cx, cz, y1 - 2.2, y1 - 2.05, 1.0, 1.0, C.woodDark, 12);
    shiny.cyl(cx, cz, y1 - 1.5, y1 - 1.45, 1.0, 1.0, C.brass, 12);
    matte.box([cx - 0.08, cz - 3, cx + 0.08, cz + 3], y1 - 1.0, y1 - 0.85, C.woodDark);
  };

  // Walls and objects, by kind. Every box also goes into the hidden collision mesh.
  const collision: THREE.BufferGeometry[] = [];
  for (const level of layout.levels) {
    const y0 = level.floorY;
    for (const w of level.walls) {
      collision.push(boxGeometry(w.box, y0, y0 + w.h));
      if (w.kind === "rail") rail(w, y0);
      else if (w.kind === "machine") machine(level.id, level.walls, w, y0);
      else if (w.kind === "crate") crate(w, y0);
      else if (w.kind === "shelf") shelf(w, y0);
      else if (w.kind === "table") table(w, y0);
      else if (w.kind === "mast") mast(w, y0);
      else steelWall(level.id, level.walls, w, y0);
    }
  }

  // Floors: weathered deck planks, riveted bridge plates, grimy hold plates.
  const floorPlane = (x0: number, z0: number, x1: number, z1: number, y: number) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    g.rotateX(-Math.PI / 2);
    g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    return g;
  };
  for (const s of layout.spaces) {
    const y = floorY(s.level);
    const [x0, z0, x1, z1] = s.rect;
    if (s.id === "deck") {
      // The deck plate is a solid slab: its underside is the hold ceiling.
      collision.push(boxGeometry(s.rect, y - DECK_THICKNESS, y));
      matte.box(s.rect, y - DECK_THICKNESS, y - 0.005, C.woodDark);
      const plank = 0.3;
      for (let z = z0; z < z1 - 1e-6; z += plank) {
        // Planks are laid in staggered lengths.
        let x = x0;
        while (x < x1 - 1e-6) {
          const len = Math.min(x1 - x, 3 + rand() * 4);
          matte.add(floorPlane(x, z, x + len - 0.02, Math.min(z + plank - 0.02, z1), y), C.wood, 0.07);
          x += len;
        }
      }
    } else {
      const tile = 1.5;
      const base = s.id === "bridge" ? C.bridgeTile : C.holdTile;
      matte.box(s.rect, y - 0.05, y + 0.005, C.steelDark);
      for (let x = x0; x < x1 - 1e-6; x += tile) {
        for (let z = z0; z < z1 - 1e-6; z += tile) {
          const xe = Math.min(x + tile, x1);
          const ze = Math.min(z + tile, z1);
          matte.add(floorPlane(x + 0.02, z + 0.02, xe - 0.02, ze - 0.02, y + 0.012), base, 0.04);
          if (s.id === "hold" && rand() < 0.08) {
            // Oil stain.
            const r = 0.3 + rand() * 0.4;
            const g = new THREE.CircleGeometry(r, 8);
            g.rotateX(-Math.PI / 2);
            g.translate(x + tile / 2, y + 0.016, z + tile / 2);
            matte.add(g, 0x161512);
          }
        }
      }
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
    const roofMat = new THREE.MeshLambertMaterial({ color: C.roof });
    disposables.push(roofMat);
    const roofMesh = new THREE.Mesh(roof, roofMat);
    group.add(roofMesh);
    collidables.push(roofMesh);
    // Ceiling beams (also seen only from inside).
    for (let x = x0 + 1.5; x < x1; x += 2.5) {
      const beam = new THREE.BoxGeometry(0.2, 0.2, z1 - z0);
      beam.translate(x, floorY(bridge.level) + BRIDGE_ROOF_Y - 0.1, (z0 + z1) / 2);
      matte.add(beam, C.steelDark);
    }
  }

  // Transition pads: hatch (dark opening, brass frame), ladder rungs, stair treads.
  for (const t of layout.transitions) {
    const y = floorY(t.from);
    const [x0, z0, x1, z1] = t.rect;
    if (t.kind === "hatch") {
      matte.box(t.rect, y + 0.005, y + 0.02, C.hatch);
      const f = 0.12;
      shiny.box([x0 - f, z0 - f, x1 + f, z0], y, y + 0.06, C.brass);
      shiny.box([x0 - f, z1, x1 + f, z1 + f], y, y + 0.06, C.brass);
      shiny.box([x0 - f, z0, x0, z1], y, y + 0.06, C.brass);
      shiny.box([x1, z0, x1 + f, z1], y, y + 0.06, C.brass);
    } else if (t.kind === "ladder") {
      matte.box(t.rect, y + 0.005, y + 0.015, C.hatch);
      const alongX = x1 - x0 >= z1 - z0;
      for (let i = 0; i < 5; i++) {
        const a = (alongX ? z0 : x0) + ((i + 0.5) * (alongX ? z1 - z0 : x1 - x0)) / 5;
        const r: Rect = alongX ? [x0 + 0.1, a - 0.04, x1 - 0.1, a + 0.04] : [a - 0.04, z0 + 0.1, a + 0.04, z1 - 0.1];
        shiny.box(r, y + 0.02, y + 0.05, C.ladder);
      }
    } else {
      matte.box(t.rect, y + 0.005, y + 0.02, C.stairs);
      for (let i = 0; i < 4; i++) {
        const z = z0 + ((i + 0.5) * (z1 - z0)) / 4;
        shiny.box([x0 + 0.05, z - 0.03, x1 - 0.05, z + 0.03], y + 0.02, y + 0.04, C.brass);
      }
    }
  }

  // Hull: red below the waterline, black topsides, a wooden rubbing strake and rivets.
  const deck = layout.spaces.find((s) => s.id === "deck");
  if (deck) {
    const [x0, z0, x1, z1] = deck.rect;
    const m = 0.5;
    const hull: Rect = [x0 - m, z0 - m, x1 + m, z1 + m];
    // Four side plates (not a solid block: its top face would show inside the hold).
    const t = 0.25;
    const sides: Rect[] = [
      [hull[0], hull[1], hull[2], hull[1] + t],
      [hull[0], hull[3] - t, hull[2], hull[3]],
      [hull[0], hull[1] + t, hull[0] + t, hull[3] - t],
      [hull[2] - t, hull[1] + t, hull[2], hull[3] - t],
    ];
    for (const r of sides) {
      matte.box(r, -5, -2.4, C.hullRed);
      matte.box(r, -2.4, -DECK_THICKNESS - 0.01, C.hullBlack);
    }
    matte.box([hull[0] - 0.08, hull[1] - 0.08, hull[2] + 0.08, hull[3] + 0.08], -0.75, -0.55, C.woodDark);
    for (const f of facesOf(hull)) rivetRow({ ...f, cx: f.cx + f.nx * 0.01, cz: f.cz + f.nz * 0.01 }, -1.3);

    const shape = new THREE.Shape().moveTo(-400, -400).lineTo(400, -400).lineTo(400, 400).lineTo(-400, 400).closePath();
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
    const seaMat = new THREE.MeshLambertMaterial({ color: C.sea, side: THREE.DoubleSide });
    disposables.push(seaMat);
    group.add(new THREE.Mesh(sea, seaMat));
  }

  // Assemble the batches.
  const matteMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const shinyMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.8, roughness: 0.38 });
  const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const lampOffMat = new THREE.MeshLambertMaterial({ color: 0x3a3020 });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  disposables.push(matteMat, shinyMat, lampMat, lampOffMat, glowMat);
  const addMesh = (batch: Batch, mat: THREE.Material, receive: boolean) => {
    const geo = batch.build();
    if (!geo) return null;
    disposables.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = receive;
    group.add(mesh);
    return mesh;
  };
  addMesh(matte, matteMat, true);
  addMesh(shiny, shinyMat, true);
  const lampMesh = addMesh(lamps, lampMat, false);
  addMesh(glow, glowMat, false);

  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
    disposables.push(geo, mat);
    if (list.length === 0) return;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  };
  instanced(new THREE.OctahedronGeometry(0.035, 0), new THREE.MeshLambertMaterial({ color: 0x23292b, flatShading: true }), rivets);
  instanced(new THREE.CylinderGeometry(0.035, 0.035, 1, 6), new THREE.MeshStandardMaterial({ color: C.iron, metalness: 0.7, roughness: 0.45 }), posts);

  // Hidden collision mesh for the camera raycast (never drawn).
  const collisionGeo = mergeGeometries(collision);
  collision.forEach((g) => g.dispose());
  disposables.push(collisionGeo);
  const collisionMat = new THREE.MeshBasicMaterial();
  disposables.push(collisionMat);
  const collisionMesh = new THREE.Mesh(collisionGeo, collisionMat);
  collisionMesh.visible = false;
  group.add(collisionMesh);
  collidables.push(collisionMesh);

  const furnaceBase = new THREE.Color(1, 1, 1);
  return {
    group,
    collidables,
    setLamps(on) {
      if (lampMesh) lampMesh.material = on ? lampMat : lampOffMat;
    },
    update(nowMs) {
      const t = nowMs / 1000;
      const f = 0.82 + 0.12 * Math.sin(t * 7.3) + 0.06 * Math.sin(t * 17.1);
      glowMat.color.copy(furnaceBase).multiplyScalar(f);
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}
