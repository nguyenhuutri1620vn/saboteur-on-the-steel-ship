/** Third-person orbit camera math (RAW_REQUIREMENT §10). Pure, so it can be unit tested. */
export interface OrbitCamera {
  /** Forward direction on the ground, radians from +X toward +Z. */
  yaw: number;
  /** Angle above the horizon, radians. */
  pitch: number;
}

export const CameraConfig = {
  distance: 4.5,
  minDistance: 0.6,
  /** Keep this far in front of whatever the camera ray hits. */
  wallPadding: 0.25,
  headHeight: 1.5,
  minPitch: (5 * Math.PI) / 180,
  maxPitch: (45 * Math.PI) / 180,
  /** Radians per pixel of swipe. */
  sensitivity: 0.006,
} as const;

/** Applies a swipe: right turns the camera right, down raises it to look more from above. */
export function applyDrag(cam: OrbitCamera, dx: number, dy: number): OrbitCamera {
  const pitch = Math.min(
    CameraConfig.maxPitch,
    Math.max(CameraConfig.minPitch, cam.pitch + dy * CameraConfig.sensitivity),
  );
  return { yaw: cam.yaw + dx * CameraConfig.sensitivity, pitch };
}

/** Unit vector from the character's head toward the camera. */
export function backDirection(cam: OrbitCamera): { x: number; y: number; z: number } {
  const c = Math.cos(cam.pitch);
  return { x: -Math.cos(cam.yaw) * c, y: Math.sin(cam.pitch), z: -Math.sin(cam.yaw) * c };
}

/** Camera distance after an obstacle hit at `hitDistance` (or none). */
export function clampDistance(hitDistance: number | null): number {
  if (hitDistance === null) return CameraConfig.distance;
  return Math.max(CameraConfig.minDistance, Math.min(CameraConfig.distance, hitDistance - CameraConfig.wallPadding));
}
