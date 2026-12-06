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
  /** The socket dropped mid-match; trying to rejoin within the reconnect window (R10). */
  onReconnecting?(): void;
  /** Rejoined. `inGame` is false if the match ended while I was away (now in the lobby). */
  onResumed?(inGame: boolean): void;
}

/** Client side of R10: retry this often, for as long as the server keeps the slot. */
export const RECONNECT_RETRY_MS = 2000;
export const RECONNECT_WINDOW_MS = 30_000;
/**
 * Mid-match the server sends a snapshot every tick (20 Hz). Silence this long means the
 * socket is dead even if no close event came (iOS freezes background pages and may drop
 * the WebSocket without telling the page).
 */
export const STALE_MS = 4000;

export interface RoomTiming {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realTiming: RoomTiming = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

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
  /** True while rejoining after a drop, until the server's first STATE_LOBBY. */
  reconnecting = false;
  private resuming = false;
  private retrying = false;
  private left = false;
  private lastMessageAt: number;

  constructor(
    private readonly conn: Connection,
    readonly matchId: string,
    readonly myUserId: string,
    /** Sent as join metadata; only used if the match ended and I rejoin the lobby as new. */
    readonly myName = "",
    private readonly timing: RoomTiming = realTiming,
  ) {
    this.lastMessageAt = timing.now();
    this.bind();
  }

  /**
   * Watchdog, called about once a second and when the page becomes visible again: if a
   * started match has gone silent, drop the socket and rejoin.
   */
  checkAlive(): void {
    if (!this.started || this.reconnecting || this.left) return;
    if (this.timing.now() - this.lastMessageAt < STALE_MS) return;
    console.warn("no server traffic, reconnecting");
    this.conn.socket.ondisconnect = () => {};
    this.conn.socket.disconnect(false);
    void this.reconnect();
  }

  private bind(): void {
    this.conn.socket.onmatchdata = (d) => this.handle(d);
    this.conn.socket.ondisconnect = () => {
      if (this.left) return;
      if (this.started) void this.reconnect();
      else this.events.onDisconnect?.();
    };
  }

  /**
   * Opens a new socket and rejoins the match until it works or the reconnect window
   * closes. A join rejected by the server (slot expired) ends the attempts at once.
   */
  private async reconnect(): Promise<void> {
    if (this.retrying) return;
    this.retrying = true;
    this.resuming = false;
    if (!this.reconnecting) {
      this.reconnecting = true;
      this.events.onReconnecting?.();
    }
    try {
      await this.retryJoin();
    } finally {
      this.retrying = false;
    }
  }

  private async retryJoin(): Promise<void> {
    const deadline = this.timing.now() + RECONNECT_WINDOW_MS;
    while (!this.left && this.timing.now() < deadline) {
      const socket = this.conn.client.createSocket(this.conn.useSSL);
      try {
        await socket.connect(this.conn.session, true);
      } catch (err) {
        console.warn("reconnect: socket failed", err);
        socket.disconnect(false);
        await this.timing.sleep(RECONNECT_RETRY_MS);
        continue;
      }
      if (this.left) return socket.disconnect(false);
      this.conn.socket = socket;
      this.lastMessageAt = this.timing.now();
      this.bind();
      this.resuming = true;
      try {
        await socket.joinMatch(this.matchId, undefined, { [JOIN_META_NAME]: this.myName });
        return; // reconnecting ends on the first STATE_LOBBY
      } catch (err) {
        console.warn("reconnect: join rejected", err);
        this.resuming = false;
        socket.disconnect(false);
        if (isServerRejection(err)) break;
        await this.timing.sleep(RECONNECT_RETRY_MS);
      }
    }
    this.reconnecting = false;
    if (!this.left) this.events.onDisconnect?.();
  }

  /** The first STATE_LOBBY after a rejoin says whether the match is still on. */
  private finishResume(state: LobbyState): void {
    this.resuming = false;
    this.reconnecting = false;
    const inGame = state.phase === "started";
    if (!inGame) this.resetGame();
    this.events.onResumed?.(inGame);
  }

  private resetGame(): void {
    this.started = false;
    this.role = null;
    this.taskState = null;
    this.meeting = null;
  }

  private handle(d: MatchData): void {
    if (d.match_id !== this.matchId || this.left) return;
    this.lastMessageAt = this.timing.now();
    switch (d.op_code) {
      case OpCode.STATE_LOBBY: {
        const state = parseLobbyState(d.data);
        if (!state) return console.warn("bad STATE_LOBBY payload");
        this.lastState = state;
        if (this.resuming) this.finishResume(state);
        this.events.onLobbyState?.(state);
        return;
      }
      case OpCode.GAME_STARTED: {
        const gs = parseGameStarted(d.data);
        if (!gs) return console.warn("bad GAME_STARTED payload");
        this.slots = gs.players;
        // A rejoin catch-up: the game view is already up; the catch-up messages that
        // follow (role, tasks, ghost, meeting, sabotage) refresh it.
        if (this.resuming) return;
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
        this.resetGame();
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

/** A join refused by the match handler arrives as a socket error `{code: number, message}`. */
function isServerRejection(err: unknown): boolean {
  return typeof err === "object" && err !== null && typeof (err as { code?: unknown }).code === "number";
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

/** Joins a match by id: used by create/join and to resume after a page reload. */
export async function joinById(conn: Connection, matchId: string, name: string): Promise<RoomResult> {
  const room = new Room(conn, matchId, conn.session.user_id ?? "", name);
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
