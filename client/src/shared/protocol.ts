/**
 * Opcodes, RPC ids and payloads shared with the server.
 * Mirror: server/protocol/protocol.go (a Go test checks the opcodes match).
 * Change both in the same commit.
 */
export const OpCode = {
  STATE_LOBBY: 100,
  GAME_START: 200,
  GAME_STARTED: 201,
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
