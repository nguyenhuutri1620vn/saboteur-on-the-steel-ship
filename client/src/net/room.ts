import type { MatchData } from "@heroiclabs/nakama-js";
import { normalizeInviteCode } from "../shared/inviteCode";
import {
  JOIN_META_NAME,
  OpCode,
  Rpc,
  encodeInputMove,
  encodeReport,
  encodeSabotage,
  encodeStation,
  encodeTarget,
  encodeValve,
  parseGameError,
  parseGameOver,
  parseGameRole,
  parseGameStarted,
  parseLobbyState,
  parseMeetingState,
  parseSabotageState,
  parseSnapshot,
  parseTaskEffect,
  parseTaskState,
  parseVoyage,
  type GameError,
  type GameOver,
  type GameRole,
  type TaskState,
  type LobbyPlayer,
  type LobbyState,
  type MeetingState,
  type SabotageKind,
  type SabotageState,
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
  onTaskState?(state: TaskState): void;
  onVoyage?(percent: number): void;
  onTaskEffect?(station: string): void;
  onGameOver?(over: GameOver): void;
  /** I was eliminated (private KILL_YOU): I am a ghost now. */
  onKilled?(): void;
  onMeeting?(state: MeetingState): void;
  onSabotage?(state: SabotageState): void;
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
  /** Latest private task list and voyage percent (kept so a late-mounted game view can catch up). */
  taskState: TaskState | null = null;
  voyage = 0;
  /** I have been eliminated this match. */
  ghost = false;
  /** The meeting in progress, or null. */
  meeting: MeetingState | null = null;
  sabotage: SabotageState = { powerCut: false, boiler: null };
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
        this.taskState = null;
        this.voyage = 0;
        this.ghost = false;
        this.meeting = null;
        this.sabotage = { powerCut: false, boiler: null };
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
      case OpCode.TASK_STATE: {
        const ts = parseTaskState(d.data);
        if (!ts) return console.warn("bad TASK_STATE payload");
        this.taskState = ts;
        this.events.onTaskState?.(ts);
        return;
      }
      case OpCode.STATE_VOYAGE: {
        const percent = parseVoyage(d.data);
        if (percent === null) return console.warn("bad STATE_VOYAGE payload");
        this.voyage = percent;
        this.events.onVoyage?.(percent);
        return;
      }
      case OpCode.TASK_EFFECT: {
        const station = parseTaskEffect(d.data);
        if (station) this.events.onTaskEffect?.(station);
        return;
      }
      case OpCode.GAME_OVER: {
        const over = parseGameOver(d.data);
        if (!over) return console.warn("bad GAME_OVER payload");
        this.started = false;
        this.role = null;
        this.taskState = null;
        this.meeting = null;
        this.events.onGameOver?.(over);
        return;
      }
      case OpCode.KILL_YOU: {
        this.ghost = true;
        this.events.onKilled?.();
        return;
      }
      case OpCode.MEETING_STATE: {
        const ms = parseMeetingState(d.data);
        if (!ms) return console.warn("bad MEETING_STATE payload");
        this.meeting = ms.phase === "ended" ? null : ms;
        this.events.onMeeting?.(ms);
        return;
      }
      case OpCode.STATE_SABOTAGE: {
        const st = parseSabotageState(d.data);
        if (!st) return console.warn("bad STATE_SABOTAGE payload");
        this.sabotage = st;
        this.events.onSabotage?.(st);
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

  /** Task requests (the server validates distance, role-independent list and timing). */
  sendTaskStart(station: string): void {
    this.send(OpCode.TASK_START, encodeStation(station));
  }

  sendTaskCancel(): void {
    this.send(OpCode.TASK_CANCEL, "{}");
  }

  sendTaskComplete(station: string): void {
    this.send(OpCode.TASK_COMPLETE, encodeStation(station));
  }

  sendKill(slot: number): void {
    this.send(OpCode.KILL_REQUEST, encodeTarget(slot));
  }

  sendReport(bodySlot: number): void {
    this.send(OpCode.MEETING_REPORT, encodeReport(bodySlot));
  }

  sendBell(): void {
    this.send(OpCode.MEETING_BELL, "{}");
  }

  /** Vote for a slot, or SKIP_VOTE (-1). */
  sendVote(slot: number): void {
    this.send(OpCode.VOTE_CAST, encodeTarget(slot));
  }

  sendSabotage(kind: SabotageKind): void {
    this.send(OpCode.SABOTAGE_START, encodeSabotage(kind));
  }

  /** Finished the breakers mini-game (S03). */
  sendFix(station: string): void {
    this.send(OpCode.SABOTAGE_FIX, encodeStation(station));
  }

  /** Grab or let go of a valve (S01). */
  sendValve(station: string, hold: boolean): void {
    this.send(OpCode.SABOTAGE_HOLD, encodeValve(station, hold));
  }

  private send(op: number, body: string): void {
    if (this.left) return;
    this.conn.socket.sendMatchState(this.matchId, op, body).catch(() => {});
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
