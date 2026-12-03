/** Gameplay constants shared by simulation code. Mirror in Go when the server needs them (M3). */
export const GameConfig = {
  /** Simulation tick in Hz; the server ticks at the same rate. */
  tickHz: 20,
  /** Stick magnitude below this is ignored. */
  stickDeadzone: 0.1,
  /** Stick magnitude below this walks; at or above it runs. */
  runThreshold: 0.7,
  walkSpeed: 2.2,
  runSpeed: 4.5,
  /** Speed multiplier while carrying a shell (T10); mirrors rules.CarrySpeedScale. */
  carrySpeedScale: 0.6,
} as const;
