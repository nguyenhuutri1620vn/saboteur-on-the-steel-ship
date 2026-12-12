import * as THREE from "three";
import { initialAnim, poseOf, startFall, stepAnim, type AnimState } from "./characterAnim";
import { BONE_DEFS, MATTE, MORPHS, SHINY, buildStoker } from "./characterModel";

/** The crew model with its animation (plan: docs/superpowers/plans/2026-12-10-steampunk-art.md). */
export interface CharacterMesh {
  /** Position and facing live here; children (name tags) follow it. */
  object: THREE.Group;
  /** Ghosts are drawn see-through (R3). */
  setGhost(ghost: boolean): void;
  /**
   * Moves the character to its rendered position for this frame. Facing turns smoothly
   * towards `heading` (sim convention, +X at 0); walking and running follow from how far
   * it moved. A jump of more than a few metres (stairs, meeting respawn) is a teleport.
   */
  place(x: number, y: number, z: number, heading: number, dt: number): void;
  /** Doing a task: focused face and work gesture. Only used for my own character. */
  setWorking(working: boolean): void;
  /** Elimination: shocked face, stagger and fall. `instant` lies down without the fall. */
  fall(instant?: boolean): void;
  dispose(): void;
}

const TELEPORT_M = 3;
const TURN_RATE = 12;

/** Shortest signed angle from a to b. */
function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

export function createCharacter(color: number, rand: () => number = Math.random): CharacterMesh {
  const { geometry } = buildStoker(color);
  const matte = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  // Brass and glass pick up the scene's environment map (set in gameView) for a polished shine.
  const shiny = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.85, roughness: 0.32 });
  const materials: THREE.Material[] = [];
  materials[MATTE] = matte;
  materials[SHINY] = shiny;

  const mesh = new THREE.SkinnedMesh(geometry, materials);
  const bones = BONE_DEFS.map((d) => {
    const b = new THREE.Bone();
    b.name = d.name;
    return b;
  });
  BONE_DEFS.forEach((d, i) => {
    const parent = d.parent ? BONE_DEFS.find((p) => p.name === d.parent)! : null;
    const at = parent ? d.at.map((v, k) => v - parent.at[k]!) : d.at;
    bones[i]!.position.set(at[0]!, at[1]!, at[2]!);
    if (parent) bones[BONE_DEFS.indexOf(parent)]!.add(bones[i]!);
  });
  mesh.add(bones[0]!);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.morphTargetInfluences = MORPHS.map(() => 0);

  // The model faces +Z; the game's characters face +X at heading 0.
  const model = new THREE.Group();
  model.rotation.y = Math.PI / 2;
  model.add(mesh);
  const object = new THREE.Group();
  object.add(model);

  const rest = bones.map((b) => b.position.y);
  let anim: AnimState = initialAnim(rand);
  let working = false;
  let placed = false;
  let yaw = 0;
  const last = new THREE.Vector3();

  const apply = () => {
    const pose = poseOf(anim);
    BONE_DEFS.forEach((d, i) => {
      const r = pose.bones[d.name];
      if (r) bones[i]!.rotation.set(r[0], r[1], r[2]);
    });
    bones[0]!.position.y = rest[0]! + pose.rootY;
    MORPHS.forEach((m, i) => (mesh.morphTargetInfluences![i] = pose.morphs[m]));
  };
  apply();

  return {
    object,
    setGhost(ghost) {
      for (const m of [matte, shiny]) {
        m.transparent = ghost;
        m.opacity = ghost ? 0.35 : 1;
        m.depthWrite = !ghost;
      }
      mesh.castShadow = !ghost;
    },
    place(x, y, z, heading, dt) {
      const target = -heading;
      let speed = 0;
      let turnRate = 0;
      const dist = Math.hypot(x - last.x, z - last.z);
      if (!placed || dist > TELEPORT_M || Math.abs(y - last.y) > 0.5) {
        yaw = target;
        placed = true;
      } else if (dt > 0) {
        speed = dist / dt;
        const step = angleDelta(yaw, target) * (1 - Math.exp(-TURN_RATE * dt));
        yaw += step;
        turnRate = step / dt;
      }
      last.set(x, y, z);
      object.position.set(x, y, z);
      object.rotation.y = yaw;
      anim = stepAnim(anim, { speed, turnRate, working }, Math.min(dt, 0.1), rand);
      apply();
    },
    setWorking(w) {
      working = w;
    },
    fall(instant = false) {
      if (anim.fallT >= 0) return;
      anim = startFall(anim, instant);
      apply();
    },
    dispose() {
      geometry.dispose();
      matte.dispose();
      shiny.dispose();
      mesh.skeleton.dispose();
    },
  };
}
