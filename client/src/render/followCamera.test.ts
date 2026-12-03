import { describe, expect, it } from "vitest";
import { CameraConfig, applyDrag, backDirection, clampDistance } from "./followCamera";

describe("followCamera", () => {
  it("places the camera behind and above the character", () => {
    const b = backDirection({ yaw: 0, pitch: Math.PI / 6 });
    expect(b.x).toBeLessThan(0);
    expect(b.y).toBeCloseTo(0.5);
    expect(b.z).toBeCloseTo(0);
    expect(Math.hypot(b.x, b.y, b.z)).toBeCloseTo(1);
  });
  it("clamps pitch while dragging", () => {
    const up = applyDrag({ yaw: 0, pitch: 0.3 }, 0, 100000);
    expect(up.pitch).toBe(CameraConfig.maxPitch);
    const down = applyDrag({ yaw: 0, pitch: 0.3 }, 0, -100000);
    expect(down.pitch).toBe(CameraConfig.minPitch);
  });
  it("drag right increases yaw", () => {
    expect(applyDrag({ yaw: 0, pitch: 0.3 }, 10, 0).yaw).toBeGreaterThan(0);
  });
  it("pulls in in front of walls, never closer than the minimum", () => {
    expect(clampDistance(null)).toBe(CameraConfig.distance);
    expect(clampDistance(2)).toBeCloseTo(2 - CameraConfig.wallPadding);
    expect(clampDistance(0.1)).toBe(CameraConfig.minDistance);
  });
});
