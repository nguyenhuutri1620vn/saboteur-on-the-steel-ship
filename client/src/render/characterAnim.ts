import { GameConfig } from "../shared/gameConfig";
import type { BoneName, MorphName } from "./characterModel";

/**
 * Procedural animation for the stoker: no keyframes, every pose is computed from a few
 * smoothed values (speed, turn rate, working, fallen). Pure functions so they can be
 * unit-tested; `character.ts` applies the pose to the bones and morph targets.
 *
 * Visual only: the simulation, prediction and interpolation never read any of this.
 */

export interface AnimInput {
  /** Rendered ground speed this frame, m/s. */
  speed: number;
  /** Heading change rate, rad/s (positive = turning left). */
  turnRate: number;
  /** Doing a task (only ever true for my own character, see plan E5). */
  working: boolean;
}

export interface AnimState {
  time: number;
  /** Stride phase, radians. */
  phase: number;
  /** 0 = standing, 1 = moving (smoothed). */
  move: number;
  /** 0 = walk, 1 = run (smoothed). */
  run: number;
  /** Smoothed lean into turns, radians. */
  bank: number;
  /** 0..1 blend into the work pose. */
  work: number;
  /** Seconds until the next blink, and progress of the current one (-1 = none). */
  blinkIn: number;
  blinkT: number;
  /** Idle look-around: current and target head yaw, seconds until a new target. */
  lookYaw: number;
  lookTarget: number;
  lookIn: number;
  /** Seconds since the fall started, or -1 while standing. */
  fallT: number;
}

export type Euler3 = [number, number, number];

export interface Pose {
  /** Root offset (bob, crouch, lying) and rotation, applied at the feet. */
  rootY: number;
  bones: Partial<Record<BoneName, Euler3>>;
  morphs: Record<MorphName, number>;
}

export const FALL_SECONDS = 0.8;
const BLINK_SECONDS = 0.14;
const STRIDE_HZ_WALK = 1.7;
const STRIDE_HZ_RUN = 2.6;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame-rate independent exponential approach. */
const approach = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const smoothstep = (t: number) => t * t * (3 - 2 * t);

export function initialAnim(rand: () => number): AnimState {
  return {
    time: rand() * 10,
    phase: 0,
    move: 0,
    run: 0,
    bank: 0,
    work: 0,
    blinkIn: 1 + rand() * 4,
    blinkT: -1,
    lookYaw: 0,
    lookTarget: 0,
    lookIn: 2 + rand() * 4,
    fallT: -1,
  };
}

/** Starts the elimination fall (or snaps to lying if `instant`, e.g. a body seen later). */
export function startFall(s: AnimState, instant = false): AnimState {
  return { ...s, fallT: instant ? FALL_SECONDS : 0 };
}

export function stepAnim(s: AnimState, input: AnimInput, dt: number, rand: () => number): AnimState {
  const n = { ...s, time: s.time + dt };
  if (n.fallT >= 0) n.fallT = Math.min(FALL_SECONDS, n.fallT + dt);
  const fallen = n.fallT >= 0;

  const moveTarget = fallen ? 0 : clamp01(input.speed / 1.2);
  const runTarget = clamp01((input.speed - GameConfig.walkSpeed) / (GameConfig.runSpeed - GameConfig.walkSpeed));
  n.move = approach(n.move, moveTarget, 8, dt);
  n.run = approach(n.run, runTarget, 6, dt);
  // Keep stepping while the legs settle, so feet do not freeze mid-stride.
  const hz = lerp(STRIDE_HZ_WALK, STRIDE_HZ_RUN, n.run);
  if (n.move > 0.02) n.phase = (n.phase + dt * 2 * Math.PI * hz) % (2 * Math.PI * 1000);
  const bankTarget = fallen ? 0 : Math.max(-0.18, Math.min(0.18, input.turnRate * 0.05 * n.move * (0.5 + n.run)));
  n.bank = approach(n.bank, bankTarget, 6, dt);
  n.work = approach(n.work, input.working && !fallen ? 1 : 0, 5, dt);

  // Blinks every 2–6 s; sometimes a quick double blink.
  if (n.blinkT >= 0) {
    n.blinkT += dt;
    if (n.blinkT >= BLINK_SECONDS) {
      n.blinkT = -1;
      n.blinkIn = rand() < 0.15 ? 0.18 : 2 + rand() * 4;
    }
  } else {
    n.blinkIn -= dt;
    if (n.blinkIn <= 0) n.blinkT = 0;
  }

  // Idle look-around: only when standing still and not working.
  n.lookIn -= dt;
  if (n.lookIn <= 0) {
    n.lookIn = 2.5 + rand() * 4;
    n.lookTarget = rand() < 0.4 ? 0 : (rand() * 2 - 1) * 0.7;
  }
  const idle = (1 - n.move) * (1 - n.work) * (fallen ? 0 : 1);
  n.lookYaw = approach(n.lookYaw, n.lookTarget * idle, 4, dt);
  return n;
}

export function poseOf(s: AnimState): Pose {
  const { move, run, work } = s;
  const sin = Math.sin(s.phase);
  const cos = Math.cos(s.phase);
  const breathe = Math.sin(s.time * 1.7);

  // Legs: thighs swing (negative x = forward), knees bend most while the leg swings forward.
  const thighAmp = lerp(0.5, 0.85, run) * move;
  const kneeAmp = lerp(0.7, 1.35, run) * move;
  const kneeBase = lerp(0.12, 0.3, run) * move;
  const leg = (p: number) => {
    const ps = Math.sin(p);
    const pc = Math.cos(p);
    const thigh = -thighAmp * ps - 0.1 * run * move;
    const knee = kneeBase + kneeAmp * Math.max(0, pc) * (0.6 + 0.4 * Math.max(0, ps));
    // Foot: roughly flat on the ground, toes up on heel strike.
    const foot = -(thigh + knee) * 0.6 - 0.15 * move * Math.max(0, ps);
    return [thigh, knee, foot] as const;
  };
  const [tL, kL, fL] = leg(s.phase);
  const [tR, kR, fR] = leg(s.phase + Math.PI);

  // Arms swing against the legs; elbows bend more when running.
  const armAmp = lerp(0.35, 0.85, run) * move;
  const elbow = -(0.12 + lerp(0.25, 1.35, run) * move);
  const idleArm = 0.03 * breathe * (1 - move);
  let uL: Euler3 = [armAmp * sin + idleArm, 0, 0.07 + 0.03 * (1 - move)];
  let uR: Euler3 = [-armAmp * sin + idleArm, 0, -0.07 - 0.03 * (1 - move)];
  let fAL: Euler3 = [elbow, 0, 0];
  let fAR: Euler3 = [elbow, 0, 0];

  // Work gesture: both hands forward, the right hand hammers / turns.
  if (work > 0.001) {
    const hit = Math.sin(s.time * 7);
    const mix = (a: Euler3, b: Euler3): Euler3 => [lerp(a[0], b[0], work), lerp(a[1], b[1], work), lerp(a[2], b[2], work)];
    uL = mix(uL, [-0.95, 0.25, 0.1]);
    fAL = mix(fAL, [-0.7, 0, 0]);
    uR = mix(uR, [-1.15 - 0.3 * hit, -0.2, -0.1]);
    fAR = mix(fAR, [-0.55 + 0.35 * hit, 0, 0]);
  }

  const bob = move * lerp(0.025, 0.06, run) * Math.abs(cos) - 0.04 * run * move;
  const lean = move * lerp(0.04, 0.28, run);
  const hipTwist = 0.12 * sin * move;

  const pose: Pose = {
    rootY: bob,
    bones: {
      root: [lean * 0.25, 0, -s.bank],
      pelvis: [0, hipTwist, 0],
      spine: [lean * 0.75 + 0.015 * breathe * (1 - move) + 0.12 * work, -hipTwist * 1.3, 0],
      head: [-lean * 0.5 + 0.28 * work + 0.02 * breathe, s.lookYaw, 0],
      upperArmL: uL,
      foreArmL: fAL,
      upperArmR: uR,
      foreArmR: fAR,
      thighL: [tL, 0, 0],
      shinL: [kL, 0, 0],
      footL: [fL, 0, 0],
      thighR: [tR, 0, 0],
      shinR: [kR, 0, 0],
      footR: [fR, 0, 0],
    },
    morphs: {
      blink: s.blinkT >= 0 ? Math.sin((s.blinkT / BLINK_SECONDS) * Math.PI) : 0,
      browFocus: Math.max(work, 0.7 * run * move),
      browWorry: 0,
      // Panting while running.
      mouthOpen: run * move * (0.55 + 0.3 * Math.sin(s.time * 9)),
      mouthO: 0,
      mouthGrit: 0.85 * work,
    },
  };
  if (s.fallT >= 0) applyFall(pose, s.fallT / FALL_SECONDS);
  return pose;
}

/** Shock, stagger back, then fall flat on the back with arms flung out; eyes close at the end. */
function applyFall(pose: Pose, t: number) {
  const stagger = clamp01(t / 0.3);
  const drop = smoothstep(clamp01((t - 0.2) / 0.65));
  // Small bounce when hitting the deck.
  const bounce = t > 0.85 ? Math.sin(((t - 0.85) / 0.15) * Math.PI) * 0.08 : 0;
  const b = pose.bones;
  b.root = [-0.25 * stagger * (1 - drop) - (Math.PI / 2) * drop + bounce, 0, 0.15 * drop];
  pose.rootY = 0.13 * drop;
  b.pelvis = [0, 0, 0];
  b.spine = [-0.2 * stagger * (1 - drop) + 0.1 * drop, 0, 0];
  b.head = [-0.35 * stagger * (1 - drop) + 0.25 * drop, 0.5 * drop, 0];
  b.upperArmL = [-1.6 * stagger * (1 - drop) - 0.3 * drop, 0, 0.3 + 1.0 * drop];
  b.upperArmR = [-1.4 * stagger * (1 - drop) - 0.2 * drop, 0, -0.3 - 1.2 * drop];
  b.foreArmL = [-0.6 * (1 - drop) - 0.2, 0, 0];
  b.foreArmR = [-0.4 * (1 - drop) - 0.3, 0, 0];
  b.thighL = [-0.35 * stagger * (1 - drop) - 0.15 * drop, 0, 0.12 * drop];
  b.shinL = [0.5 * stagger * (1 - drop) + 0.35 * drop, 0, 0];
  b.footL = [-0.2, 0, 0];
  b.thighR = [0.1 * stagger * (1 - drop) + 0.1 * drop, 0, -0.08 * drop];
  b.shinR = [0.2 * stagger * (1 - drop) + 0.1 * drop, 0, 0];
  b.footR = [-0.1, 0, 0];
  const awake = t < 0.92;
  pose.morphs = {
    blink: awake ? -0.4 * stagger : 1,
    browFocus: 0,
    browWorry: awake ? 1 : 0.4,
    mouthOpen: 0,
    mouthO: awake ? 1 : 0.35,
    mouthGrit: 0,
  };
}
