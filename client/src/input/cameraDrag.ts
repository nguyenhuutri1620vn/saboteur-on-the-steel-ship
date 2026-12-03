/**
 * Swipe (touch) or drag (mouse) on the zone to rotate the camera. Accumulates the
 * deltas; the game reads and resets them once per frame.
 */
export function createCameraDrag(zone: HTMLElement): { take(): { dx: number; dy: number }; dispose(): void } {
  let dx = 0;
  let dy = 0;
  const last = new Map<number, { x: number; y: number }>();
  const down = (e: PointerEvent) => {
    last.set(e.pointerId, { x: e.clientX, y: e.clientY });
    zone.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    const p = last.get(e.pointerId);
    if (!p) return;
    dx += e.clientX - p.x;
    dy += e.clientY - p.y;
    last.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: PointerEvent) => last.delete(e.pointerId);
  zone.addEventListener("pointerdown", down);
  zone.addEventListener("pointermove", move);
  zone.addEventListener("pointerup", up);
  zone.addEventListener("pointercancel", up);
  return {
    take() {
      const out = { dx, dy };
      dx = 0;
      dy = 0;
      return out;
    },
    dispose() {
      zone.removeEventListener("pointerdown", down);
      zone.removeEventListener("pointermove", move);
      zone.removeEventListener("pointerup", up);
      zone.removeEventListener("pointercancel", up);
    },
  };
}
