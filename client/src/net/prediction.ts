import type { Layout } from "../physics/layout";
import { stepMovement, type MoveState } from "../physics/movement";
import { GameConfig } from "../shared/gameConfig";

export interface InputPacket {
  seq: number;
  ix: number;
  iz: number;
  /** Speed multiplier (carrying a shell); local only, the server derives it itself. */
  scale: number;
}

/** Wire quantization for one stick axis: -1..1 → -100..100. */
export function quantizeAxis(v: number): number {
  return Math.max(-100, Math.min(100, Math.round(v * 100)));
}

/** Drop history older than this many inputs if the server stops acknowledging (10 s). */
const MAX_HISTORY = 200;
const DT = 1 / GameConfig.tickHz;

/**
 * Client-side prediction for the local player: inputs are applied immediately and
 * remembered; each snapshot resets to the server's state and replays the inputs the
 * server has not processed yet. Same function + same inputs = same result, so a
 * correction is only visible when the server disagreed (e.g. dropped an input).
 */
export class Predictor {
  state: MoveState;
  /** How many reconciliations moved us (mismatch with the server); shown in the debug HUD. */
  corrections = 0;
  private seq = 0;
  private history: InputPacket[] = [];

  constructor(
    initial: MoveState,
    private readonly layout: Layout,
  ) {
    this.state = initial;
  }

  /** Applies a local input now and returns the packet to send. */
  apply(ix: number, iz: number, scale = 1): InputPacket {
    const packet = { seq: ++this.seq, ix, iz, scale };
    this.history.push(packet);
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.state = this.step(this.state, packet);
    return packet;
  }

  /** The server applied inputs up to `ackSeq` and the result was `server`. */
  reconcile(ackSeq: number, server: { x: number; z: number; level: string }): void {
    this.history = this.history.filter((p) => p.seq > ackSeq);
    let s: MoveState = { ...server, heading: this.state.heading };
    for (const p of this.history) s = this.step(s, p);
    if (s.x !== this.state.x || s.z !== this.state.z || s.level !== this.state.level) this.corrections++;
    this.state = s;
  }

  get pending(): number {
    return this.history.length;
  }

  private step(s: MoveState, p: InputPacket): MoveState {
    return stepMovement(s, { x: p.ix / 100, z: p.iz / 100 }, DT, this.layout, p.scale);
  }
}
