import type { MatchData } from "@heroiclabs/nakama-js";
import { describe, expect, it, vi } from "vitest";
import { OpCode } from "../shared/protocol";
import type { ClientLike, Connection, SocketLike } from "./connection";
import { RECONNECT_RETRY_MS, RECONNECT_WINDOW_MS, Room, STALE_MS, RoomMessages, createRoom, joinRoom, roomErrorMessage } from "./room";

const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const lobby = {
  code: "ABC234",
  phase: "lobby",
  hostId: "u1",
  minPlayers: 2,
  maxPlayers: 10,
  players: [{ id: "u1", name: "Ann", connected: true }],
};

function fakeConn(opts: { rpc?: ClientLike["rpc"]; joinMatch?: SocketLike["joinMatch"] } = {}) {
  const socket: SocketLike = {
    connect: async () => ({}) as never,
    disconnect: () => {},
    joinMatch: vi.fn(opts.joinMatch ?? (async () => ({}))),
    leaveMatch: vi.fn(async () => {}),
    sendMatchState: vi.fn(async () => {}),
    onmatchdata: () => {},
    ondisconnect: () => {},
  };
  const client: ClientLike = {
    authenticateDevice: async () => ({}) as never,
    createSocket: () => socket,
    rpc: vi.fn(
      opts.rpc ??
        (async (_s, id) =>
          id === "create_room" ? { payload: { matchId: "m1", code: "ABC234" } } : { payload: { matchId: "m1" } }),
    ),
  };
  const conn: Connection = { client, session: { user_id: "u1" } as never, socket, useSSL: false };
  const push = (op: number, data: unknown, matchId = "m1") =>
    socket.onmatchdata({ match_id: matchId, op_code: op, data: enc(data) } as MatchData);
  return { conn, socket, client, push };
}

describe("createRoom", () => {
  it("creates then joins with the name as metadata", async () => {
    const { conn, socket } = fakeConn();
    const res = await createRoom(conn, "  Ann ");
    expect(res.ok).toBe(true);
    expect(socket.joinMatch).toHaveBeenCalledWith("m1", undefined, { name: "Ann" });
    expect(res.ok && res.room.myUserId).toBe("u1");
  });

  it("rejects an empty name without calling the server", async () => {
    const { conn, client } = fakeConn();
    expect(await createRoom(conn, "   ")).toEqual({ ok: false, message: RoomMessages.invalidName });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("joinRoom", () => {
  it("normalizes the code before asking the server", async () => {
    const { conn, client } = fakeConn();
    const res = await joinRoom(conn, "abc-234", "Bob");
    expect(res.ok).toBe(true);
    expect(client.rpc).toHaveBeenCalledWith(conn.session, "find_room", { code: "ABC234" });
  });

  it("rejects a malformed code locally", async () => {
    const { conn, client } = fakeConn();
    expect(await joinRoom(conn, "ab1", "Bob")).toEqual({ ok: false, message: RoomMessages.invalidCode });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("maps 404 to room not found", async () => {
    const { conn } = fakeConn({
      rpc: async () => {
        throw { status: 404 };
      },
    });
    expect(await joinRoom(conn, "ABC234", "Bob")).toEqual({ ok: false, message: RoomMessages.notFound });
  });

  it("passes through the server's join rejection and cleans up", async () => {
    const { conn, socket } = fakeConn({
      joinMatch: async () => {
        throw { code: 3, message: "Game already started" };
      },
    });
    expect(await joinRoom(conn, "ABC234", "Bob")).toEqual({ ok: false, message: "Game already started" });
    expect(socket.leaveMatch).toHaveBeenCalledWith("m1");
  });
});

describe("Room", () => {
  it("keeps the STATE_LOBBY that arrives during the join", async () => {
    const { conn, push } = fakeConn({
      joinMatch: async () => {
        push(OpCode.STATE_LOBBY, lobby);
        return {};
      },
    });
    const res = await createRoom(conn, "Ann");
    expect(res.ok && res.room.lastState).toEqual(lobby);
  });

  it("dispatches events and ignores other matches and garbage", async () => {
    const { conn, push } = fakeConn();
    const res = await createRoom(conn, "Ann");
    if (!res.ok) throw new Error("join failed");
    const onLobbyState = vi.fn();
    const onGameStarted = vi.fn();
    const onError = vi.fn();
    res.room.events = { onLobbyState, onGameStarted, onError };
    push(OpCode.STATE_LOBBY, lobby, "other");
    push(OpCode.STATE_LOBBY, { nope: 1 });
    push(12345, {});
    push(OpCode.STATE_LOBBY, lobby);
    push(OpCode.GAME_ERROR, { code: "not_host", message: "m" });
    push(OpCode.GAME_STARTED, { players: [{ id: "u2", name: "Bob", connected: true }, { id: "u1", name: "Ann", connected: true }] });
    expect(onLobbyState).toHaveBeenCalledTimes(1);
    expect(res.room.mySlot).toBe(1);
    expect(onError).toHaveBeenCalledWith({ code: "not_host", message: "m" });
    expect(onGameStarted).toHaveBeenCalledTimes(1);
    expect(res.room.started).toBe(true);
  });

  it("sends GAME_START and stops dispatching after leave", async () => {
    const { conn, socket, push } = fakeConn();
    const res = await createRoom(conn, "Ann");
    if (!res.ok) throw new Error("join failed");
    await res.room.requestStart();
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.GAME_START, "");
    const onLobbyState = vi.fn();
    const onDisconnect = vi.fn();
    res.room.events = { onLobbyState, onDisconnect };
    await res.room.leave();
    push(OpCode.STATE_LOBBY, lobby);
    socket.ondisconnect(new Event("close"));
    expect(onLobbyState).not.toHaveBeenCalled();
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it("reports a socket disconnect while in the room", async () => {
    const { conn, socket } = fakeConn();
    const res = await createRoom(conn, "Ann");
    if (!res.ok) throw new Error("join failed");
    const onDisconnect = vi.fn();
    res.room.events = { onDisconnect };
    socket.ondisconnect(new Event("close"));
    expect(onDisconnect).toHaveBeenCalledTimes(1);
  });
});

describe("Room in game", () => {
  it("dispatches snapshots and sends inputs", async () => {
    const { conn, socket, push } = fakeConn();
    const res = await createRoom(conn, "Ann");
    if (!res.ok) throw new Error("join failed");
    const onSnapshot = vi.fn();
    res.room.events = { onSnapshot };
    socket.onmatchdata({ match_id: "m1", op_code: OpCode.STATE_SNAPSHOT, data: new TextEncoder().encode("[5,1,0]") } as MatchData);
    push(OpCode.STATE_SNAPSHOT, { not: "an array" });
    expect(onSnapshot).toHaveBeenCalledWith({ tick: 5, ackSeq: 1, players: [] });
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    res.room.sendInput(3, 100, -20, 12);
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.INPUT_MOVE, "[3,100,-20,12]");
    const onRole = vi.fn();
    res.room.events = { onRole };
    push(OpCode.GAME_ROLE, { role: "sailor", teammates: [] });
    expect(onRole).toHaveBeenCalledWith({ role: "sailor", teammates: [] });
    expect(res.room.role?.role).toBe("sailor");
  });
});

describe("Room tasks (M5)", () => {
  it("keeps task state and voyage, sends task requests, resets on game over", async () => {
    const { conn, socket, push } = fakeConn();
    const res = await createRoom(conn, "Ann");
    if (!res.ok) throw new Error("join failed");
    const room = res.room;
    const onTaskState = vi.fn();
    const onVoyage = vi.fn();
    const onTaskEffect = vi.fn();
    const onGameOver = vi.fn();
    room.events = { onTaskState, onVoyage, onTaskEffect, onGameOver };
    push(OpCode.GAME_STARTED, { players: [{ id: "u1", name: "Ann", connected: true }] });
    const ts = { tasks: [{ id: "T01", steps: [false] }], active: "", carrying: false };
    push(OpCode.TASK_STATE, ts);
    push(OpCode.STATE_VOYAGE, { percent: 25 });
    push(OpCode.STATE_VOYAGE, { percent: 250 });
    push(OpCode.TASK_EFFECT, { station: "furnace" });
    expect(onTaskState).toHaveBeenCalledWith(ts);
    expect(room.taskState).toEqual(ts);
    expect(onVoyage).toHaveBeenCalledTimes(1);
    expect(room.voyage).toBe(25);
    expect(onTaskEffect).toHaveBeenCalledWith("furnace");

    room.sendTaskStart("furnace");
    room.sendTaskComplete("furnace");
    room.sendTaskCancel();
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.TASK_START, '{"station":"furnace"}');
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.TASK_COMPLETE, '{"station":"furnace"}');
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.TASK_CANCEL, "{}");

    const over = { winner: "sailors", reason: "voyage", roles: [{ id: "u1", name: "Ann", role: "sailor" }] };
    push(OpCode.GAME_OVER, over);
    expect(onGameOver).toHaveBeenCalledWith(over);
    expect(room.started).toBe(false);
    expect(room.taskState).toBeNull();
  });
});

describe("Room eliminations and meetings (M6)", () => {
  it("tracks ghost and meeting state and sends requests", async () => {
    const { conn, socket, push } = fakeConn();
    const res = await createRoom(conn, "Ann");
    if (!res.ok) throw new Error("join failed");
    const room = res.room;
    const onKilled = vi.fn();
    const onMeeting = vi.fn();
    room.events = { onKilled, onMeeting };
    push(OpCode.GAME_STARTED, { players: [{ id: "u1", name: "Ann", connected: true }] });
    push(OpCode.KILL_YOU, {});
    expect(onKilled).toHaveBeenCalled();
    expect(room.ghost).toBe(true);
    const ms = { phase: "voting", endsInMs: 1000, caller: 0, reason: "bell", body: -1, dead: [0], voted: [] };
    push(OpCode.MEETING_STATE, ms);
    expect(room.meeting).toEqual(ms);
    push(OpCode.MEETING_STATE, { ...ms, phase: "ended" });
    expect(room.meeting).toBeNull();
    expect(onMeeting).toHaveBeenCalledTimes(2);
    room.sendKill(2);
    room.sendReport(1);
    room.sendBell();
    room.sendVote(-1);
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.KILL_REQUEST, '{"target":2}');
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.MEETING_REPORT, '{"body":1}');
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.MEETING_BELL, "{}");
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.VOTE_CAST, '{"target":-1}');
    const onSabotage = vi.fn();
    room.events = { onSabotage };
    push(OpCode.STATE_SABOTAGE, { powerCut: true, boiler: null });
    expect(onSabotage).toHaveBeenCalledWith({ powerCut: true, boiler: null });
    room.sendSabotage("S01");
    room.sendFix("breakers");
    room.sendValve("valve-b", false);
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.SABOTAGE_START, '{"kind":"S01"}');
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.SABOTAGE_FIX, '{"station":"breakers"}');
    expect(socket.sendMatchState).toHaveBeenCalledWith("m1", OpCode.SABOTAGE_HOLD, '{"station":"valve-b","hold":false}');
    push(OpCode.GAME_STARTED, { players: [{ id: "u1", name: "Ann", connected: true }] });
    expect(room.ghost).toBe(false);
    expect(room.sabotage.powerCut).toBe(false);
  });
});

describe("Room reconnect (R10)", () => {
  type Step = "ok" | "connectFails" | "joinNetErr" | "joinRejected";

  /** A connection whose replacement sockets behave as `steps` says, one per attempt. */
  function reconnectRig(steps: Step[]) {
    const first = fakeConn();
    const sockets: SocketLike[] = [];
    let clock = 0;
    const timing = { now: () => clock, sleep: async (ms: number) => void (clock += ms) };
    first.client.createSocket = () => {
      const step = steps[sockets.length] ?? "connectFails";
      const s: SocketLike = {
        connect: async () => {
          if (step === "connectFails") throw new Error("offline");
          return {} as never;
        },
        disconnect: vi.fn(),
        joinMatch: vi.fn(async () => {
          if (step === "joinNetErr") throw new Error("socket closed");
          if (step === "joinRejected") throw { code: 4, message: "Game already started" };
          return {};
        }),
        leaveMatch: vi.fn(async () => {}),
        sendMatchState: vi.fn(async () => {}),
        onmatchdata: () => {},
        ondisconnect: () => {},
      };
      sockets.push(s);
      return s;
    };
    const room = new Room(first.conn, "m1", "u1", "Ann", timing);
    const events = { onReconnecting: vi.fn(), onResumed: vi.fn(), onDisconnect: vi.fn(), onGameStarted: vi.fn() };
    room.events = events;
    const pushOn = (s: SocketLike, op: number, data: unknown) =>
      s.onmatchdata({ match_id: "m1", op_code: op, data: enc(data) } as MatchData);
    pushOn(first.socket, OpCode.GAME_STARTED, { players: [{ id: "u1", name: "Ann", connected: true }] });
    events.onGameStarted.mockClear();
    const drop = async () => {
      first.socket.ondisconnect(new Event("close"));
      for (let i = 0; i < 50; i++) await Promise.resolve();
    };
    return { room, events, sockets, drop, pushOn, conn: first.conn, timing };
  }

  it("retries until a new socket rejoins, then resumes the game in place", async () => {
    const { room, events, sockets, drop, pushOn, conn } = reconnectRig(["connectFails", "joinNetErr", "ok"]);
    await drop();
    expect(events.onReconnecting).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(3);
    expect(sockets[2]?.joinMatch).toHaveBeenCalledWith("m1", undefined, { name: "Ann" });
    expect(conn.socket).toBe(sockets[2]);
    const s = sockets[2]!;
    pushOn(s, OpCode.GAME_STARTED, { players: [{ id: "u1", name: "Ann", connected: true }] });
    pushOn(s, OpCode.STATE_LOBBY, { ...lobby, phase: "started" });
    expect(events.onGameStarted).not.toHaveBeenCalled();
    expect(events.onResumed).toHaveBeenCalledWith(true);
    expect(room.started && !room.reconnecting).toBe(true);
    room.sendBell();
    expect(s.sendMatchState).toHaveBeenCalledWith("m1", OpCode.MEETING_BELL, "{}");
  });

  it("starts over if the new socket drops before the catch-up arrives", async () => {
    const { events, sockets, drop, pushOn } = reconnectRig(["ok", "ok"]);
    await drop();
    sockets[0]!.ondisconnect(new Event("close"));
    for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(sockets).toHaveLength(2);
    pushOn(sockets[1]!, OpCode.STATE_LOBBY, { ...lobby, phase: "started" });
    expect(events.onReconnecting).toHaveBeenCalledTimes(1);
    expect(events.onResumed).toHaveBeenCalledWith(true);
  });

  it("watchdog rejoins a started match that went silent", async () => {
    const { room, events, sockets, pushOn, timing } = reconnectRig(["ok"]);
    room.checkAlive();
    expect(events.onReconnecting).not.toHaveBeenCalled();
    await timing.sleep(STALE_MS);
    room.checkAlive();
    for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(events.onReconnecting).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(1);
    pushOn(sockets[0]!, OpCode.STATE_LOBBY, { ...lobby, phase: "started" });
    expect(events.onResumed).toHaveBeenCalledWith(true);
  });

  it("reports a match that ended while away", async () => {
    const { room, events, sockets, drop, pushOn } = reconnectRig(["ok"]);
    await drop();
    pushOn(sockets[0]!, OpCode.STATE_LOBBY, lobby);
    expect(events.onResumed).toHaveBeenCalledWith(false);
    expect(room.started).toBe(false);
  });

  it("gives up at once when the server rejects the rejoin", async () => {
    const { events, sockets, drop } = reconnectRig(["joinRejected", "ok"]);
    await drop();
    expect(sockets).toHaveLength(1);
    expect(events.onDisconnect).toHaveBeenCalledTimes(1);
  });

  it("gives up after the reconnect window", async () => {
    const { events, sockets, drop } = reconnectRig([]);
    await drop();
    expect(sockets).toHaveLength(RECONNECT_WINDOW_MS / RECONNECT_RETRY_MS);
    expect(events.onDisconnect).toHaveBeenCalledTimes(1);
  });
});

describe("roomErrorMessage", () => {
  it("falls back to a generic message", () => {
    expect(roomErrorMessage(new TypeError("Failed to fetch"))).toBe(RoomMessages.generic);
    expect(roomErrorMessage({ status: 500 })).toBe(RoomMessages.generic);
    expect(roomErrorMessage(undefined)).toBe(RoomMessages.generic);
  });
});
