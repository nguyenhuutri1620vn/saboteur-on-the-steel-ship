export interface RemoteState {
  x: number;
  z: number;
  level: number;
  heading: number;
}

interface Entry extends RemoteState {
  tick: number;
}

const KEEP = 30;

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/**
 * Snapshot buffer for other players. Rendering samples it slightly in the past so
 * there are (almost) always two snapshots to blend between.
 */
export class InterpolationBuffer {
  private bySlot = new Map<number, Entry[]>();

  /** Adds one snapshot; slots missing from it are forgotten (left or not visible). */
  push(tick: number, players: { slot: number; state: RemoteState }[]): void {
    const seen = new Set<number>();
    for (const { slot, state } of players) {
      seen.add(slot);
      const list = this.bySlot.get(slot) ?? [];
      const last = list[list.length - 1];
      if (last && last.tick >= tick) continue;
      list.push({ tick, ...state });
      if (list.length > KEEP) list.shift();
      this.bySlot.set(slot, list);
    }
    for (const slot of [...this.bySlot.keys()]) if (!seen.has(slot)) this.bySlot.delete(slot);
  }

  slots(): number[] {
    return [...this.bySlot.keys()];
  }

  /** State at a (fractional) server tick; clamps to the oldest/newest known snapshot. */
  sample(slot: number, tick: number): RemoteState | null {
    const list = this.bySlot.get(slot);
    if (!list || list.length === 0) return null;
    const first = list[0]!;
    if (tick <= first.tick) return first;
    for (let i = 1; i < list.length; i++) {
      const b = list[i]!;
      if (tick <= b.tick) {
        const a = list[i - 1]!;
        if (a.level !== b.level) return b; // went through a hatch: no blending across levels
        const t = (tick - a.tick) / (b.tick - a.tick);
        return {
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          level: b.level,
          heading: lerpAngle(a.heading, b.heading, t),
        };
      }
    }
    return list[list.length - 1]!;
  }
}

/**
 * Estimates the server's current tick from snapshot arrival times. Early packets move
 * the estimate forward at once; late ones only nudge it, so jitter does not make
 * rendering jump backwards.
 */
export class ServerClock {
  private offsetMs: number | null = null;

  constructor(
    private readonly tickMs: number,
    /** How far in the past other players are rendered (CLAUDE.md: ~100 ms). */
    private readonly delayMs = 100,
  ) {}

  onSnapshot(tick: number, nowMs: number): void {
    const offset = tick * this.tickMs - nowMs;
    if (this.offsetMs === null || offset > this.offsetMs) this.offsetMs = offset;
    else this.offsetMs += (offset - this.offsetMs) * 0.05;
  }

  /** The server tick to render other players at. */
  renderTick(nowMs: number): number {
    if (this.offsetMs === null) return 0;
    return (nowMs + this.offsetMs - this.delayMs) / this.tickMs;
  }
}
