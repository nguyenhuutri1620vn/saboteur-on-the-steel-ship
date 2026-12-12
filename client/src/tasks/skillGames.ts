/**
 * Pure rules for the skill mini-games (no DOM, unit tested). miniGames.ts draws them.
 * Times are in milliseconds; positions are 0..1 unless noted.
 */

// --- Sweeping gauge (T04 furnace draught, T10 ramming) ---

/** Needle position 0..1..0 sweeping back and forth with the given full period. */
export function needleAt(tMs: number, periodMs: number): number {
  const u = (((tMs / periodMs) % 1) + 1) % 1;
  return u < 0.5 ? u * 2 : 2 - u * 2;
}

export interface GaugeRule {
  /** Hits needed to finish. */
  target: number;
  /** Green zone half-width for the first hit, and how much it shrinks per hit. */
  half: number;
  shrink: number;
  minHalf: number;
  /** Hits lost on a miss (never below 0). */
  missPenalty: number;
}

export interface GaugeState {
  hits: number;
  center: number;
  half: number;
}

export const FURNACE_RULE: GaugeRule = { target: 5, half: 0.13, shrink: 0.015, minHalf: 0.07, missPenalty: 1 };
export const RAM_RULE: GaugeRule = { target: 3, half: 0.1, shrink: 0, minHalf: 0.1, missPenalty: 0 };

/** A zone centre that keeps the whole zone on the dial. */
function zoneCenter(half: number, rand: () => number): number {
  return half + rand() * (1 - 2 * half);
}

export function newGauge(rule: GaugeRule, rand: () => number = Math.random): GaugeState {
  return { hits: 0, center: zoneCenter(rule.half, rand), half: rule.half };
}

/** Tap at needle position `pos`. A hit moves and shrinks the zone; a miss costs hits. */
export function gaugeTap(
  s: GaugeState,
  pos: number,
  rule: GaugeRule,
  rand: () => number = Math.random,
): { state: GaugeState; hit: boolean; done: boolean } {
  if (Math.abs(pos - s.center) <= s.half) {
    const hits = s.hits + 1;
    const half = Math.max(rule.minHalf, rule.half - rule.shrink * hits);
    return { state: { hits, half, center: zoneCenter(half, rand) }, hit: true, done: hits >= rule.target };
  }
  return { state: { ...s, hits: Math.max(0, s.hits - rule.missPenalty) }, hit: false, done: false };
}

// --- Reefs in the waves (T01) ---

export const REEF_TARGET = 5;
export const REEF_SPAWN_MS = 650;
export const REEF_LIFE_MS = 1100;
export const DECOY_LIFE_MS = 1400;
export const DECOY_CHANCE = 0.35;
export const MAX_SPOTS = 3;

export interface Spot {
  id: number;
  decoy: boolean;
  x: number;
  y: number;
  bornMs: number;
}

export function spawnSpot(id: number, nowMs: number, rand: () => number = Math.random): Spot {
  return { id, decoy: rand() < DECOY_CHANCE, x: 0.1 + rand() * 0.8, y: 0.15 + rand() * 0.7, bornMs: nowMs };
}

export function spotAlive(s: Spot, nowMs: number): boolean {
  return nowMs - s.bornMs < (s.decoy ? DECOY_LIFE_MS : REEF_LIFE_MS);
}

/** Score after tapping a spot: a reef counts, a whitecap (decoy) costs one. */
export function reefScore(score: number, tapped: Spot): number {
  return tapped.decoy ? Math.max(0, score - 1) : score + 1;
}

// --- Rolling lock reels (T08) ---

export const REEL_STEP_MS = 220;
export const REEL_COUNT = 3;

/** Random lock code: three digits, e.g. "407". */
export function lockCode(rand: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < REEL_COUNT; i++) s += String(Math.floor(rand() * 10));
  return s;
}

/** Digit showing on a rolling reel that started at `offset` (reels roll at different speeds). */
export function reelDigit(tMs: number, offset: number, stepMs: number = REEL_STEP_MS): number {
  return (offset + Math.floor(tMs / stepMs)) % 10;
}

// --- Shell along the channel (T10 ammo store) ---

export type Point = readonly [number, number];

/** Channel centre line in a 300 x 160 box, and its half-width (same units). */
export const CHANNEL: Point[] = [
  [24, 130],
  [110, 130],
  [110, 40],
  [190, 40],
  [190, 120],
  [276, 120],
];
export const CHANNEL_HALF = 15;
export const CHANNEL_W = 300;
export const CHANNEL_H = 160;

function segInfo(p: Point, a: Point, b: Point): { d: number; t: number } {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2));
  return { d: Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dz * t)), t };
}

/** Distance from p to the channel centre line and progress along it (0 start, 1 end). */
export function channelInfo(p: Point, path: Point[] = CHANNEL): { dist: number; progress: number } {
  const lens = path.slice(1).map((b, i) => Math.hypot(b[0] - path[i]![0], b[1] - path[i]![1]));
  const total = lens.reduce((a, b) => a + b, 0);
  let best = { dist: Infinity, progress: 0 };
  let before = 0;
  for (let i = 0; i < lens.length; i++) {
    const { d, t } = segInfo(p, path[i]!, path[i + 1]!);
    if (d < best.dist) best = { dist: d, progress: (before + t * lens[i]!) / total };
    before += lens[i]!;
  }
  return best;
}

/**
 * Moving the shell from `from` to `to`: sampled every few units so a fast swipe cannot
 * jump across a wall. Returns "wall" if any sample leaves the channel.
 */
export function dragShell(
  from: Point,
  to: Point,
  path: Point[] = CHANNEL,
  half: number = CHANNEL_HALF,
): { result: "ok" | "wall" | "done"; progress: number } {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 3));
  let progress = 0;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const info = channelInfo([from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k], path);
    if (info.dist > half) return { result: "wall", progress: info.progress };
    progress = info.progress;
  }
  return { result: progress >= 0.97 ? "done" : "ok", progress };
}

// --- Breakers in the flashed order (S03 fix) ---

export const BREAKER_COUNT = 5;
export const BREAKER_FLASH_MS = 420;

/** A random order to flip the breakers in. */
export function breakerOrder(rand: () => number = Math.random): number[] {
  const list = Array.from({ length: BREAKER_COUNT }, (_, i) => i);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/** Flip breaker `idx` after `flipped` correct flips. A wrong flip resets the panel. */
export function breakerPress(order: number[], flipped: number, idx: number): { flipped: number; result: "ok" | "wrong" | "done" } {
  if (order[flipped] !== idx) return { flipped: 0, result: "wrong" };
  const next = flipped + 1;
  return { flipped: next, result: next === order.length ? "done" : "ok" };
}
