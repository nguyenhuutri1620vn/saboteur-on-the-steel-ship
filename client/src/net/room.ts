import type { MatchData } from "@heroiclabs/nakama-js";
import { normalizeInviteCode } from "../shared/inviteCode";
import {
  JOIN_META_NAME,
  OpCode,
  Rpc,
  encodeInputMove,
  parseGameError,
  parseGameRole,
  parseGameStarted,
  parseLobbyState,
  parseSnapshot,
  type GameError,
  type GameRole,
  type LobbyPlayer,
  type LobbyState,
  type Snapshot,
} from "../shared/protocol";
import type { Connection } from "./connection";

export interface RoomEvents {
  onLobbyState?(state: LobbyState): void;
  onGameStarted?(): void;
  onError?(error: GameError): void;
  onDisconnect?(): void;
  onSnapshot?(snapshot: Snapshot): void;
  onRole?(role: GameRole): void;
}

export type RoomResult = { ok: true; room: Room } | { ok: false; message: string };

export const RoomMessages = {
  invalidName: "Please enter a name.",
  invalidCode: "That code is not valid. Codes have 6 letters or digits.",
  notFound: "Room not found. Check the code.",
  generic: "Could not join the room. Try again.",
} as const;

/**
 * One joined room. Handlers are installed before joining so the first STATE_LOBBY,
 * which the server sends during the join, is never missed: it is kept in `lastState`.
 */
export class Room {
  events: RoomEvents = {};
  lastState: LobbyState | null = null;
  started = false;
  /** Players in slot order, from GAME_STARTED. */
  slots: LobbyPlayer[] = [];
  /** My secret role, from GAME_ROLE (null until it arrives). */
  role: GameRole | null = null;
  private left = false;

  constructor(
    private readonly conn: Connection,
    readonly matchId: string,
    readonly myUserId: string,
  ) {
    conn.socket.onmatchdata = (d) => this.handle(d);
    conn.socket.ondisconnect = () => {
      if (!this.left) this.events.onDisconnect?.();
    };
  }

  private handle(d: MatchData): void {
    if (d.match_id !== this.matchId || this.left) return;
    switch (d.op_code) {
      case OpCode.STATE_LOBBY: {
        const state = parseLobbyState(d.data);
        if (!state) return console.warn("bad STATE_LOBBY payload");
        this.lastState = state;
        this.events.onLobbyState?.(state);
        return;
      }
      case OpCode.GAME_STARTED: {
        const gs = parseGameStarted(d.data);
        if (!gs) return console.warn("bad GAME_STARTED payload");
        this.slots = gs.players;
        this.started = true;
        this.events.onGameStarted?.();
        return;
      }
      case OpCode.GAME_ROLE: {
        const role = parseGameRole(d.data);
        if (!role) return console.warn("bad GAME_ROLE payload");
        this.role = role;
        this.events.onRole?.(role);
        return;
      }
      case OpCode.STATE_SNAPSHOT: {
        const snap = parseSnapshot(d.data);
        if (snap) this.events.onSnapshot?.(snap);
        return;
      }
      case OpCode.GAME_ERROR: {
        const err = parseGameError(d.data);
        if (err) this.events.onError?.(err);
        return;
      }
    }
  }

  /** Sends one tick of movement input. Fire-and-forget: a lost packet is corrected by reconciliation. */
  sendInput(seq: number, ix: number, iz: number, lookCrad: number): void {
    if (this.left) return;
    this.conn.socket
      .sendMatchState(this.matchId, OpCode.INPUT_MOVE, encodeInputMove(seq, ix, iz, lookCrad))
      .catch(() => {});
  }

  /** My slot index, or -1 if not in the started game. */
  get mySlot(): number {
    return this.slots.findIndex((p) => p.id === this.myUserId);
  }

  /** Asks the server to start. `forceSaboteur` is honoured by dev servers only (R11). */
  requestStart(forceSaboteur?: string): Promise<void> {
    const body = forceSaboteur ? JSON.stringify({ saboteur: forceSaboteur }) : "";
    return this.conn.socket.sendMatchState(this.matchId, OpCode.GAME_START, body);
  }

  async leave(): Promise<void> {
    if (this.left) return;
    this.left = true;
    this.conn.socket.onmatchdata = () => {};
    this.conn.socket.ondisconnect = () => {};
    try {
      await this.conn.socket.leaveMatch(this.matchId);
    } catch (err) {
      console.warn("leaveMatch failed", err);
    }
  }
}

/** Maps an RPC or socket error to a message for the player. */
export function roomErrorMessage(err: unknown): string {
  if (typeof err === "object" && err !== null) {
    const status = (err as { status?: unknown }).status;
    if (status === 404) return RoomMessages.notFound;
    if (status === 400) return RoomMessages.invalidCode;
    // Socket errors ({code, message}) carry the server's join rejection reason, written for players.
    const { code, message } = err as { code?: unknown; message?: unknown };
    if (typeof code === "number" && typeof message === "string" && message !== "") return message;
  }
  return RoomMessages.generic;
}

async function joinById(conn: Connection, matchId: string, name: string): Promise<RoomResult> {
  const room = new Room(conn, matchId, conn.session.user_id ?? "");
  try {
    await conn.socket.joinMatch(matchId, undefined, { [JOIN_META_NAME]: name });
    return { ok: true, room };
  } catch (err) {
    await room.leave();
    return { ok: false, message: roomErrorMessage(err) };
  }
}

function cleanName(name: string): string | null {
  const n = name.trim();
  return n === "" ? null : n;
}

/** Creates a room on the server and joins it as host. */
export async function createRoom(conn: Connection, rawName: string): Promise<RoomResult> {
  const name = cleanName(rawName);
  if (!name) return { ok: false, message: RoomMessages.invalidName };
  try {
    const res = await conn.client.rpc(conn.session, Rpc.CREATE_ROOM, {});
    const matchId = (res.payload as { matchId?: unknown } | undefined)?.matchId;
    if (typeof matchId !== "string") return { ok: false, message: RoomMessages.generic };
    return await joinById(conn, matchId, name);
  } catch (err) {
    console.warn("create room failed", err);
    return { ok: false, message: RoomMessages.generic };
  }
}

/** Looks up a room by invite code and joins it. */
export async function joinRoom(conn: Connection, rawCode: string, rawName: string): Promise<RoomResult> {
  const name = cleanName(rawName);
  if (!name) return { ok: false, message: RoomMessages.invalidName };
  const code = normalizeInviteCode(rawCode);
  if (!code) return { ok: false, message: RoomMessages.invalidCode };
  let matchId: unknown;
  try {
    const res = await conn.client.rpc(conn.session, Rpc.FIND_ROOM, { code });
    matchId = (res.payload as { matchId?: unknown } | undefined)?.matchId;
  } catch (err) {
    return { ok: false, message: roomErrorMessage(err) };
  }
  if (typeof matchId !== "string") return { ok: false, message: RoomMessages.generic };
  return joinById(conn, matchId, name);
}
