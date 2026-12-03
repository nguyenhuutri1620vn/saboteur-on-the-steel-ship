/**
 * Fixed-timestep loop: the simulation always advances in equal ticks (like the
 * server), while rendering runs at whatever FPS the device manages and blends
 * between the last two ticks using `alpha`.
 */
export class FixedLoop {
  private acc = 0;

  constructor(
    readonly stepSec: number,
    private readonly onTick: () => void,
    /** Long frames (tab in background) are capped so we never run hundreds of ticks at once. */
    private readonly maxFrameSec = 0.25,
  ) {}

  /** Advances by a frame's duration; returns alpha in [0, 1) for render interpolation. */
  advance(frameSec: number): number {
    this.acc += Math.min(Math.max(frameSec, 0), this.maxFrameSec);
    while (this.acc >= this.stepSec) {
      this.acc -= this.stepSec;
      this.onTick();
    }
    return this.acc / this.stepSec;
  }
}
