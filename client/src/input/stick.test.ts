import { describe, expect, it } from "vitest";
import { cameraRelativeMove, keyboardStick, strongerStick } from "./stick";

describe("keyboardStick", () => {
  it("maps WASD and normalizes diagonals", () => {
    expect(keyboardStick(new Set(["KeyW"]))).toEqual({ x: 0, y: 1 });
    const d = keyboardStick(new Set(["KeyW", "KeyD"]));
    expect(Math.hypot(d.x, d.y)).toBeCloseTo(1);
  });
  it("opposite keys cancel", () => {
    expect(keyboardStick(new Set(["KeyW", "KeyS"]))).toEqual({ x: 0, y: 0 });
  });
  it("shift walks", () => {
    expect(keyboardStick(new Set(["ArrowUp", "ShiftLeft"]))).toEqual({ x: 0, y: 0.5 });
  });
});

describe("strongerStick", () => {
  it("picks the longer stick", () => {
    expect(strongerStick({ x: 0.2, y: 0 }, { x: 0, y: 1 })).toEqual({ x: 0, y: 1 });
  });
});

describe("cameraRelativeMove", () => {
  it("forward follows the camera yaw", () => {
    const m = cameraRelativeMove({ x: 0, y: 1 }, Math.PI / 2);
    expect(m.x).toBeCloseTo(0);
    expect(m.z).toBeCloseTo(1);
  });
  it("right is 90° clockwise from forward seen from above (toward +Z when facing +X)", () => {
    const m = cameraRelativeMove({ x: 1, y: 0 }, 0);
    expect(m.x).toBeCloseTo(0);
    expect(m.z).toBeCloseTo(1);
  });
  it("keeps the stick magnitude", () => {
    const m = cameraRelativeMove({ x: 0.3, y: 0.4 }, 1.234);
    expect(Math.hypot(m.x, m.z)).toBeCloseTo(0.5);
  });
});
