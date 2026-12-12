import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createCharacter } from "./character";
import { FALL_SECONDS, initialAnim, poseOf, startFall, stepAnim, type AnimState } from "./characterAnim";
import { BONES, MORPHS, buildStoker } from "./characterModel";

/** Deterministic random source. */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function run(s: AnimState, speed: number, seconds: number, rand: () => number, working = false) {
  for (let t = 0; t < seconds; t += 1 / 60) s = stepAnim(s, { speed, turnRate: 0, working }, 1 / 60, rand);
  return s;
}

describe("stoker model", () => {
  it("is one geometry with a matte and a shiny group (2 draw calls), under the triangle budget", () => {
    const { geometry, triangles } = buildStoker(0xd9a441);
    expect(geometry.groups).toHaveLength(2);
    // 10 players + bodies must stay under ~25k triangles (plan E6 budget).
    expect(triangles).toBeLessThan(2000);
    expect(geometry.morphAttributes.position).toHaveLength(MORPHS.length);
    geometry.dispose();
  });

  it("weights every vertex to valid bones, summing to 1", () => {
    const { geometry } = buildStoker(0xffffff);
    const idx = geometry.getAttribute("skinIndex");
    const w = geometry.getAttribute("skinWeight");
    const boneCount = Object.keys(BONES).length;
    for (let i = 0; i < w.count; i++) {
      expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 5);
      expect(idx.getX(i)).toBeLessThan(boneCount);
    }
    geometry.dispose();
  });

  it("puts the player colour on the model", () => {
    const accent = new THREE.Color(0x00ff00);
    const { geometry } = buildStoker(0x00ff00);
    const col = geometry.getAttribute("color");
    let found = 0;
    for (let i = 0; i < col.count; i++) if (col.getX(i) === accent.r && col.getY(i) === accent.g && col.getZ(i) === accent.b) found++;
    expect(found).toBeGreaterThan(50);
    geometry.dispose();
  });
});

describe("stoker animation", () => {
  it("stands still with straight legs when not moving", () => {
    const rand = seeded();
    const pose = poseOf(run(initialAnim(rand), 0, 2, rand));
    expect(Math.abs(pose.bones.thighL![0])).toBeLessThan(0.02);
    expect(Math.abs(pose.bones.shinL![0])).toBeLessThan(0.02);
  });

  it("swings the legs and bends the knees while walking", () => {
    const rand = seeded();
    let s = run(initialAnim(rand), 2.2, 1, rand);
    let maxThigh = 0;
    let maxKnee = 0;
    for (let i = 0; i < 60; i++) {
      s = stepAnim(s, { speed: 2.2, turnRate: 0, working: false }, 1 / 60, rand);
      const p = poseOf(s);
      maxThigh = Math.max(maxThigh, Math.abs(p.bones.thighL![0]));
      maxKnee = Math.max(maxKnee, p.bones.shinL![0]);
    }
    expect(maxThigh).toBeGreaterThan(0.3);
    expect(maxKnee).toBeGreaterThan(0.4);
  });

  it("blends into a run gradually: more lean and panting at run speed", () => {
    const rand = seeded();
    const walk = poseOf(run(initialAnim(rand), 2.2, 2, rand));
    const first = poseOf(stepAnim(run(initialAnim(rand), 2.2, 2, rand), { speed: 4.5, turnRate: 0, working: false }, 1 / 60, rand));
    const running = poseOf(run(initialAnim(rand), 4.5, 2, rand));
    expect(running.bones.spine![0]).toBeGreaterThan(walk.bones.spine![0]);
    // One frame after speeding up the lean has barely changed (no snap).
    expect(first.bones.spine![0] - walk.bones.spine![0]).toBeLessThan(0.05);
    expect(running.morphs.mouthOpen).toBeGreaterThan(0.2);
    expect(walk.morphs.mouthOpen).toBeLessThan(0.05);
  });

  it("blinks every few seconds", () => {
    const rand = seeded(7);
    let s = initialAnim(rand);
    let blinks = 0;
    let closed = false;
    for (let t = 0; t < 20; t += 1 / 60) {
      s = stepAnim(s, { speed: 0, turnRate: 0, working: false }, 1 / 60, rand);
      const shut = poseOf(s).morphs.blink > 0.5;
      if (shut && !closed) blinks++;
      closed = shut;
    }
    expect(blinks).toBeGreaterThanOrEqual(3);
    expect(blinks).toBeLessThanOrEqual(12);
  });

  it("shows a focused face and raises the hands while working", () => {
    const rand = seeded();
    const p = poseOf(run(initialAnim(rand), 0, 1.5, rand, true));
    expect(p.morphs.browFocus).toBeGreaterThan(0.8);
    expect(p.morphs.mouthGrit).toBeGreaterThan(0.6);
    expect(p.bones.upperArmL![0]).toBeLessThan(-0.7);
  });

  it("falls with a shocked face and ends lying on the back with eyes closed", () => {
    const rand = seeded();
    let s = startFall(run(initialAnim(rand), 0, 0.5, rand));
    s = run(s, 0, 0.15, rand);
    const mid = poseOf(s);
    expect(mid.morphs.mouthO).toBe(1);
    expect(mid.morphs.browWorry).toBe(1);
    s = run(s, 0, FALL_SECONDS, rand);
    const end = poseOf(s);
    expect(end.bones.root![0]).toBeCloseTo(-Math.PI / 2, 1);
    expect(end.morphs.blink).toBe(1);
    // Movement no longer animates a body.
    expect(poseOf(run(s, 4.5, 1, rand)).bones.root![0]).toBeCloseTo(-Math.PI / 2, 1);
  });

  it("can lie down instantly (a body seen after the fall)", () => {
    const rand = seeded();
    const end = poseOf(startFall(initialAnim(rand), true));
    expect(end.bones.root![0]).toBeCloseTo(-Math.PI / 2, 1);
  });
});

describe("createCharacter", () => {
  it("builds one skinned mesh, turns smoothly and treats long jumps as teleports", () => {
    const c = createCharacter(0xd9a441, seeded());
    const meshes: THREE.SkinnedMesh[] = [];
    c.object.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) meshes.push(o);
    });
    expect(meshes).toHaveLength(1);

    c.place(0, 0, 0, 0, 1 / 60);
    expect(c.object.rotation.y).toBeCloseTo(0);
    c.place(0.03, 0, 0, Math.PI / 2, 1 / 60);
    const y1 = c.object.rotation.y;
    expect(y1).toBeLessThan(0);
    expect(y1).toBeGreaterThan(-Math.PI / 2);
    c.place(20, -4, 0, Math.PI, 1 / 60);
    expect(Math.abs(c.object.rotation.y)).toBeCloseTo(Math.PI);
    c.dispose();
  });

  it("makes ghosts see-through", () => {
    const c = createCharacter(0xffffff, seeded());
    c.setGhost(true);
    c.object.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) {
        for (const m of o.material as THREE.Material[]) {
          expect(m.transparent).toBe(true);
          expect(m.opacity).toBeLessThan(0.5);
        }
      }
    });
    c.dispose();
  });
});
