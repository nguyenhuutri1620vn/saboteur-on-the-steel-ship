import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Layout } from "../physics/layout";

const SMOKE_PUFFS = 14;
const SMOKE_SECONDS = 4;
const TURRET_SWING_SECONDS = 2.5;
const MARKER_COLOR = 0xf2c94c;

export interface ShipEffects {
  group: THREE.Group;
  /** Plays a visual task effect (TASK_EFFECT): "furnace" smoke, "bow-turret" swing. */
  play(station: string): void;
  /** Shows a marker on each station id in the list, hides the others. */
  setMarkers(stations: string[]): void;
  update(dtSeconds: number, nowMs: number): void;
  dispose(): void;
}

/**
 * Decor and visual feedback (§6 "visual tasks"): the funnel smoke after T04, the bow
 * turret swinging after T10, and pulsing rings on the stations I can use.
 */
export function createShipEffects(layout: Layout): ShipEffects {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(d: T) => (disposables.push(d), d);
  const levelY = (id: string) => layout.levels.find((l) => l.id === id)?.floorY ?? 0;

  // Funnel(s) from decor boxes.
  let smokeOrigin = new THREE.Vector3(0, 8, 0);
  // Rusty smokestack: soot-black top, rust-red body, iron bands (one merged mesh per funnel).
  const funnelMat = track(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  for (const d of layout.decor) {
    const [x0, z0, x1, z1] = d.box;
    const r = (x1 - x0) / 2;
    const parts: THREE.BufferGeometry[] = [];
    const ring = (y0: number, y1: number, rr: number, hex: number) => {
      const g = new THREE.CylinderGeometry(rr, rr, y1 - y0, 14).toNonIndexed();
      g.deleteAttribute("uv");
      g.translate(0, (y0 + y1) / 2 - d.h / 2, 0);
      const c = new THREE.Color(hex);
      const n = g.getAttribute("position").count;
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]!), 3));
      parts.push(g);
    };
    ring(0, d.h * 0.8, r, 0x6e3524);
    ring(d.h * 0.8, d.h, r, 0x1b1b1d);
    for (const t of [0.12, 0.4, 0.68]) ring(d.h * t, d.h * t + 0.15, r + 0.05, 0x2a2d30);
    ring(d.h - 0.12, d.h, r + 0.08, 0x2a2d30);
    const geo = track(mergeGeometries(parts));
    parts.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(geo, funnelMat);
    mesh.position.set((x0 + x1) / 2, d.y0 + d.h / 2, (z0 + z1) / 2);
    group.add(mesh);
    if (d.kind === "funnel") smokeOrigin = new THREE.Vector3((x0 + x1) / 2, d.y0 + d.h, (z0 + z1) / 2);
  }

  // Smoke: a small pool of puffs in one InstancedMesh (1 draw call).
  const smokeMat = track(new THREE.MeshLambertMaterial({ color: 0x3b3b3b, transparent: true, opacity: 0.75 }));
  const smoke = new THREE.InstancedMesh(track(new THREE.IcosahedronGeometry(0.6, 0)), smokeMat, SMOKE_PUFFS);
  smoke.frustumCulled = false;
  smoke.visible = false;
  group.add(smoke);
  let smokeLeft = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();

  // Bow turret: a base and a barrel, rotating on its station.
  const turretStation = layout.stations.find((s) => s.id === "bow-turret");
  const turret = new THREE.Group();
  const steel = track(new THREE.MeshLambertMaterial({ color: 0x55606a }));
  const base = new THREE.Mesh(track(new THREE.CylinderGeometry(0.9, 1.1, 1.0, 10)), steel);
  base.position.y = 0.5;
  const barrel = new THREE.Mesh(track(new THREE.CylinderGeometry(0.15, 0.18, 2.4, 8)), steel);
  barrel.rotation.z = Math.PI / 2;
  barrel.position.set(1.4, 0.8, 0);
  turret.add(base, barrel);
  if (turretStation) {
    // Sit just ahead of the station (towards the bow) so the player stands behind it.
    // Sit on top of the blockout block ahead of the station (towards the bow).
    const tx = turretStation.pos[0] + 1.6;
    const tz = turretStation.pos[1];
    const block = layout.levels
      .find((l) => l.id === turretStation.level)
      ?.walls.find((w) => tx >= w.box[0] && tx <= w.box[2] && tz >= w.box[1] && tz <= w.box[3]);
    turret.position.set(tx, levelY(turretStation.level) + (block?.h ?? 0), tz);
    group.add(turret);
  }
  let swingLeft = 0;

  // Station markers: flat rings, one InstancedMesh.
  const ringMat = track(new THREE.MeshBasicMaterial({ color: MARKER_COLOR, transparent: true, opacity: 0.8 }));
  const ringGeo = track(new THREE.RingGeometry(0.45, 0.6, 24));
  ringGeo.rotateX(-Math.PI / 2);
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, Math.max(layout.stations.length, 1));
  rings.frustumCulled = false;
  group.add(rings);
  let shown = new Set<string>();

  return {
    group,
    play(station) {
      if (station === "furnace") smokeLeft = SMOKE_SECONDS;
      if (station === "bow-turret") swingLeft = TURRET_SWING_SECONDS;
    },
    setMarkers(stations) {
      shown = new Set(stations);
    },
    update(dt, nowMs) {
      // Markers pulse; hidden ones are scaled to zero.
      const pulse = 1 + 0.12 * Math.sin(nowMs / 250);
      layout.stations.forEach((s, i) => {
        const k = shown.has(s.id) ? pulse : 0;
        m.compose(v.set(s.pos[0], levelY(s.level) + 0.03, s.pos[1]), q.identity(), sc.set(k, k, k));
        rings.setMatrixAt(i, m);
      });
      rings.instanceMatrix.needsUpdate = true;

      if (smokeLeft > 0) {
        smokeLeft = Math.max(0, smokeLeft - dt);
        smoke.visible = smokeLeft > 0;
        const t = nowMs / 1000;
        for (let i = 0; i < SMOKE_PUFFS; i++) {
          const phase = (t * 0.6 + i / SMOKE_PUFFS) % 1;
          const s = (0.5 + phase * 1.8) * Math.min(1, smokeLeft);
          v.set(smokeOrigin.x - phase * 3, smokeOrigin.y + phase * 5, smokeOrigin.z + Math.sin(i * 1.7 + t) * 0.4);
          m.compose(v, q.identity(), sc.set(s, s, s));
          smoke.setMatrixAt(i, m);
        }
        smoke.instanceMatrix.needsUpdate = true;
      }

      if (swingLeft > 0) {
        swingLeft = Math.max(0, swingLeft - dt);
        const p = 1 - swingLeft / TURRET_SWING_SECONDS;
        turret.rotation.y = Math.sin(p * Math.PI * 2) * 0.9;
        barrel.position.x = 1.4 - (swingLeft > TURRET_SWING_SECONDS - 0.3 ? 0.3 : 0);
      }
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      smoke.dispose();
      rings.dispose();
    },
  };
}
