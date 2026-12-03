/**
 * Opcodes, RPC ids and payloads shared with the server.
 * Mirror: server/protocol/protocol.go (a Go test checks the opcodes match).
 * Change both in the same commit.
 */
export const OpCode = {
  INPUT_MOVE: 1,
  TASK_START: 10,
  TASK_CANCEL: 11,
  TASK_COMPLETE: 12,
  STATE_LOBBY: 100,
  STATE_SNAPSHOT: 101,
  STATE_VOYAGE: 102,
  TASK_STATE: 110,
  TASK_EFFECT: 111,
  GAME_START: 200,
  GAME_STARTED: 201,
  GAME_ROLE: 202,
  GAME_OVER: 203,
  GAME_ERROR: 299,
} as const;

export const Rpc = {
  CREATE_ROOM: "create_room",
  FIND_ROOM: "find_room",
} as const;

/** Match join metadata key holding the display name. */
export const JOIN_META_NAME = "name";

export type Phase = "lobby" | "started";

export interface LobbyPlayer {
  id: string;
  name: string;
}

export interface LobbyState {
  code: string;
  phase: Phase;
  hostId: string;
  minPlayers: number;
  maxPlayers: number;
  players: LobbyPlayer[];
}

export type GameErrorCode = "not_host" | "not_enough_players" | "already_started";

export interface GameError {
  code: string;
  message: string;
}

/** GAME_STARTED payload: players in slot order. */
export interface GameStarted {
  players: LobbyPlayer[];
}

/** One player in a STATE_SNAPSHOT (positions in millimetres, heading in centiradians). */
export interface SnapshotEntry {
  slot: number;
  xMm: number;
  zMm: number;
  level: number;
  headingCrad: number;
}

export interface Snapshot {
  tick: number;
  ackSeq: number;
  players: SnapshotEntry[];
}

export const SNAPSHOT_ENTRY_LEN = 5;

/** Decodes STATE_SNAPSHOT: [tick, ackSeq, n, (slot, x_mm, z_mm, level, heading_crad)*n]. */
export function parseSnapshot(bytes: Uint8Array): Snapshot | null {
  const v = parseJson(bytes);
  if (!Array.isArray(v) || v.length < 3 || !v.every(isInt)) return null;
  const [tick, ackSeq, n] = v as number[];
  if (n === undefined || n < 0 || v.length !== 3 + n * SNAPSHOT_ENTRY_LEN) return null;
  const players: SnapshotEntry[] = [];
  for (let i = 0; i < n; i++) {
    const o = 3 + i * SNAPSHOT_ENTRY_LEN;
    const [slot, xMm, zMm, level, headingCrad] = (v as number[]).slice(o, o + SNAPSHOT_ENTRY_LEN) as [
      number, number, number, number, number,
    ];
    players.push({ slot, xMm, zMm, level, headingCrad });
  }
  return { tick: tick!, ackSeq: ackSeq!, players };
}

/** Encodes INPUT_MOVE: [seq, ix, iz, look_crad] with ix/iz in -100..100. */
export function encodeInputMove(seq: number, ix: number, iz: number, lookCrad: number): string {
  return JSON.stringify([seq, ix, iz, lookCrad]);
}

/** Camera yaw → wire centiradians in [-314, 314] (server accepts ±315). */
export function encodeLook(yaw: number): number {
  const wrapped = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  return Math.max(-314, Math.min(314, Math.round(wrapped * 100)));
}

export type Role = "sailor" | "saboteur";

/** Private GAME_ROLE payload. */
export interface GameRole {
  role: Role;
  teammates: string[];
}

export function parseGameRole(bytes: Uint8Array): GameRole | null {
  const v = parseJson(bytes);
  if (!isRecord(v) || (v.role !== "sailor" && v.role !== "saboteur") || !Array.isArray(v.teammates)) return null;
  if (!v.teammates.every(isString)) return null;
  return { role: v.role, teammates: v.teammates as string[] };
}

/** Decodes GAME_STARTED; null if malformed. */
export function parseGameStarted(bytes: Uint8Array): GameStarted | null {
  const v = parseJson(bytes);
  if (!isRecord(v) || !Array.isArray(v.players)) return null;
  const players: LobbyPlayer[] = [];
  for (const p of v.players) {
    if (!isRecord(p) || !isString(p.id) || !isString(p.name)) return null;
    players.push({ id: p.id, name: p.name });
  }
  return { players };
}

export interface CreateRoomResponse {
  matchId: string;
  code: string;
}

export interface FindRoomResponse {
  matchId: string;
}

const decoder = new TextDecoder();

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const isString = (v: unknown): v is string => typeof v === "string";
const isInt = (v: unknown): v is number => Number.isInteger(v);

/** Decodes a STATE_LOBBY payload; returns null for anything malformed. */
export function parseLobbyState(bytes: Uint8Array): LobbyState | null {
  const v = parseJson(bytes);
  if (!isRecord(v)) return null;
  const { code, phase, hostId, minPlayers, maxPlayers, players } = v;
  if (!isString(code) || !isString(hostId) || !isInt(minPlayers) || !isInt(maxPlayers)) return null;
  if (phase !== "lobby" && phase !== "started") return null;
  if (!Array.isArray(players)) return null;
  const list: LobbyPlayer[] = [];
  for (const p of players) {
    if (!isRecord(p) || !isString(p.id) || !isString(p.name)) return null;
    list.push({ id: p.id, name: p.name });
  }
  return { code, phase, hostId, minPlayers, maxPlayers, players: list };
}

/** Decodes a GAME_ERROR payload; returns null for anything malformed. */
export function parseGameError(bytes: Uint8Array): GameError | null {
  const v = parseJson(bytes);
  if (!isRecord(v) || !isString(v.code) || !isString(v.message)) return null;
  return { code: v.code, message: v.message };
}

/** TASK_START / TASK_COMPLETE payload. */
export function encodeStation(station: string): string {
  return JSON.stringify({ station });
}

/** One task in TASK_STATE: which steps are done. */
export interface TaskStateEntry {
  id: string;
  steps: boolean[];
}

/** Private TASK_STATE payload (same shape for both roles, R8). */
export interface TaskState {
  tasks: TaskStateEntry[];
  active: string;
  carrying: boolean;
}

export function parseTaskState(bytes: Uint8Array): TaskState | null {
  const v = parseJson(bytes);
  if (!isRecord(v) || !Array.isArray(v.tasks) || !isString(v.active) || typeof v.carrying !== "boolean") return null;
  const tasks: TaskStateEntry[] = [];
  for (const t of v.tasks) {
    if (!isRecord(t) || !isString(t.id) || !Array.isArray(t.steps) || !t.steps.every((b) => typeof b === "boolean")) {
      return null;
    }
    tasks.push({ id: t.id, steps: t.steps as boolean[] });
  }
  return { tasks, active: v.active, carrying: v.carrying };
}

/** STATE_VOYAGE: percent 0..100, or null if malformed. */
export function parseVoyage(bytes: Uint8Array): number | null {
  const v = parseJson(bytes);
  if (!isRecord(v) || !isInt(v.percent) || v.percent < 0 || v.percent > 100) return null;
  return v.percent;
}

/** TASK_EFFECT: the station whose visual effect plays. */
export function parseTaskEffect(bytes: Uint8Array): string | null {
  const v = parseJson(bytes);
  return isRecord(v) && isString(v.station) ? v.station : null;
}

export interface RoleReveal {
  id: string;
  name: string;
  role: Role;
}

export type Winner = "sailors" | "saboteurs";

/** GAME_OVER payload: roles become public once the match ends. */
export interface GameOver {
  winner: Winner;
  reason: string;
  roles: RoleReveal[];
}

export function parseGameOver(bytes: Uint8Array): GameOver | null {
  const v = parseJson(bytes);
  if (!isRecord(v) || (v.winner !== "sailors" && v.winner !== "saboteurs") || !isString(v.reason)) return null;
  if (!Array.isArray(v.roles)) return null;
  const roles: RoleReveal[] = [];
  for (const r of v.roles) {
    if (!isRecord(r) || !isString(r.id) || !isString(r.name) || (r.role !== "sailor" && r.role !== "saboteur")) {
      return null;
    }
    roles.push({ id: r.id, name: r.name, role: r.role });
  }
  return { winner: v.winner, reason: v.reason, roles };
}
