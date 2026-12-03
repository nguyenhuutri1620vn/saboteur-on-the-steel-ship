/** What the game view renders for one character. Level is the layout level id. */
export interface CharacterView {
  x: number;
  z: number;
  level: string;
  heading: number;
}

export interface RemoteView extends CharacterView {
  slot: number;
  name: string;
  /** An eliminated player (the server only sends these to ghosts). */
  ghost: boolean;
}

/** A body lying where a player was eliminated (R4). */
export interface BodyView {
  slot: number;
  x: number;
  z: number;
  level: string;
}

/**
 * Supplies positions to the game view. The local driver simulates alone (dev sandbox);
 * the net driver predicts the local player and interpolates everyone else.
 */
export interface GameDriver {
  /**
   * Fixed tick: quantized camera-relative input (-100..100), camera yaw (centiradians)
   * and the speed multiplier (slower while carrying a shell).
   */
  tick(ix: number, iz: number, lookCrad: number, speedScale: number): void;
  /** The local player, blended `alpha` of the way from the previous tick to the current one. */
  me(alpha: number): CharacterView;
  /** Other players to draw this frame. */
  others(nowMs: number): RemoteView[];
  /** Bodies I can see. */
  bodies(): BodyView[];
  /** One line for the debug HUD. */
  debug(): string;
  dispose(): void;
}

export function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/** Blends two simulation states for rendering; snaps across level changes. */
export function blend(prev: CharacterView, curr: CharacterView, alpha: number): CharacterView {
  if (prev.level !== curr.level) return curr;
  return {
    x: prev.x + (curr.x - prev.x) * alpha,
    z: prev.z + (curr.z - prev.z) * alpha,
    level: curr.level,
    heading: lerpAngle(prev.heading, curr.heading, alpha),
  };
}
