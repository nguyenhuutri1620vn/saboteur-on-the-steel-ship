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
  /** Eliminations (mirror server/rules/kill.go). The server re-checks everything. */
  killRange: 1.5,
  killCooldownMs: 30_000,
  killGraceMs: 15_000,
  /** Inputs the saboteur stands still for after an elimination (~1 s). */
  killFreezeInputs: 20,
  /** Sabotages (mirror server/rules/sabotage.go, R6, R7). */
  sabotageCooldownMs: 30_000,
  sabotageGraceMs: 15_000,
  powerCutRangeSailor: 3.5,
  powerCutRangeSaboteur: 7,
  /** The power cut darkens the deck too (night sky). */
  powerCutDeckRangeSailor: 6,
  powerCutDeckRangeSaboteur: 10,
  /** Report a body within this distance (mirror rules.ReportRange). */
  reportRange: 3,
} as const;
