import type { MoveInput } from "../physics/movement";

/** A 2D stick: x right, y up (away from the player), length 0..1. */
export interface Stick {
  x: number;
  y: number;
}

export const ZERO_STICK: Stick = { x: 0, y: 0 };

/** Desktop walk modifier: Shift caps the stick below the run threshold. */
export const KEYBOARD_WALK_SCALE = 0.5;

/** WASD/arrow keys (KeyboardEvent.code values) → stick. */
export function keyboardStick(pressed: ReadonlySet<string>): Stick {
  let x = 0;
  let y = 0;
  if (pressed.has("KeyW") || pressed.has("ArrowUp")) y += 1;
  if (pressed.has("KeyS") || pressed.has("ArrowDown")) y -= 1;
  if (pressed.has("KeyD") || pressed.has("ArrowRight")) x += 1;
  if (pressed.has("KeyA") || pressed.has("ArrowLeft")) x -= 1;
  const len = Math.hypot(x, y);
  if (len === 0) return ZERO_STICK;
  const scale = pressed.has("ShiftLeft") || pressed.has("ShiftRight") ? KEYBOARD_WALK_SCALE : 1;
  return { x: (x / len) * scale, y: (y / len) * scale };
}

/** Uses whichever stick is pushed further (touch joystick or keyboard). */
export function strongerStick(a: Stick, b: Stick): Stick {
  return Math.hypot(a.x, a.y) >= Math.hypot(b.x, b.y) ? a : b;
}

/**
 * Turns a screen stick into ship-local movement relative to the camera.
 * `yaw` is the camera's forward direction, measured from +X toward +Z.
 */
export function cameraRelativeMove(stick: Stick, yaw: number): MoveInput {
  const fx = Math.cos(yaw);
  const fz = Math.sin(yaw);
  // Right vector = forward × up = (-fz, fx).
  return { x: fx * stick.y - fz * stick.x, z: fz * stick.y + fx * stick.x };
}
