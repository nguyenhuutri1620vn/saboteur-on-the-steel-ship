import { describe, expect, it } from "vitest";
import {
  encodeInputMove,
  encodeReport,
  encodeTarget,
  encodeLook,
  parseGameError,
  parseGameOver,
  parseGameRole,
  parseGameStarted,
  parseLobbyState,
  parseMeetingState,
  parseSabotageState,
  encodeSabotage,
  encodeValve,
  parseSnapshot,
  parseTaskEffect,
  parseTaskState,
  parseVoyage,
} from "./protocol";

const enc = (v: unknown) => new TextEncoder().encode(typeof v === "string" ? v : JSON.stringify(v));

const good = {
  code: "ABC234",
  phase: "lobby",
  hostId: "u1",
  minPlayers: 2,
  maxPlayers: 10,
  players: [{ id: "u1", name: "Ann", connected: true }],
};

describe("parseLobbyState", () => {
  it("accepts a valid payload", () => {
    expect(parseLobbyState(enc(good))).toEqual(good);
  });

  it("drops unknown fields", () => {
    const parsed = parseLobbyState(enc({ ...good, players: [{ id: "u1", name: "Ann", role: "x" }], extra: 1 }));
    expect(parsed?.players[0]).toEqual({ id: "u1", name: "Ann", connected: true });
    expect(parsed).not.toHaveProperty("extra");
  });

  it.each([
    ["not json", "{{"],
    ["array", []],
    ["bad phase", { ...good, phase: "voting" }],
    ["missing code", { ...good, code: undefined }],
    ["float min", { ...good, minPlayers: 2.5 }],
    ["bad player", { ...good, players: [{ id: 1, name: "x" }] }],
    ["players not array", { ...good, players: {} }],
  ])("rejects %s", (_, payload) => {
    expect(parseLobbyState(enc(payload))).toBeNull();
  });
});

describe("parseGameError", () => {
  it("accepts a valid payload", () => {
    expect(parseGameError(enc({ code: "not_host", message: "m" }))).toEqual({ code: "not_host", message: "m" });
  });
  it("rejects garbage", () => {
    expect(parseGameError(enc("nope"))).toBeNull();
    expect(parseGameError(enc({ code: 1, message: "m" }))).toBeNull();
  });
});

describe("snapshot and input", () => {
  it("decodes the server's snapshot layout", () => {
    // Same bytes as TestEncodeSnapshot in server/protocol/protocol_test.go.
    expect(parseSnapshot(enc("[7,3,2,0,-12000,2500,0,157,0,1,5,6,1,-314,2]"))).toEqual({
      tick: 7,
      ackSeq: 3,
      players: [
        { slot: 0, xMm: -12000, zMm: 2500, level: 0, headingCrad: 157, flags: 0 },
        { slot: 1, xMm: 5, zMm: 6, level: 1, headingCrad: -314, flags: 2 },
      ],
    });
  });
  it("rejects malformed snapshots", () => {
    for (const bad of ["{}", "[1,2]", "[1,2,1,0,0]", "[1,2,1,0,0,0,0,0,0.5]", "[1,2,1,0,0,0,0,0]", '[1,2,0,"x"]']) {
      expect(parseSnapshot(enc(bad))).toBeNull();
    }
  });
  it("encodes INPUT_MOVE", () => {
    expect(encodeInputMove(12, -100, 55, -157)).toBe("[12,-100,55,-157]");
  });
  it("wraps and clamps the look angle", () => {
    expect(encodeLook(0)).toBe(0);
    expect(encodeLook(Math.PI / 2)).toBe(157);
    expect(encodeLook(2 * Math.PI + 0.5)).toBe(50);
    expect(Math.abs(encodeLook(Math.PI))).toBe(314);
  });
  it("parses GAME_ROLE", () => {
    expect(parseGameRole(enc({ role: "saboteur", teammates: ["u2"] }))).toEqual({ role: "saboteur", teammates: ["u2"] });
    expect(parseGameRole(enc({ role: "captain", teammates: [] }))).toBeNull();
    expect(parseGameRole(enc({ role: "sailor" }))).toBeNull();
  });
  it("parses GAME_STARTED", () => {
    expect(parseGameStarted(enc({ players: [{ id: "u1", name: "Ann", connected: true }] }))).toEqual({ players: [{ id: "u1", name: "Ann", connected: true }] });
    expect(parseGameStarted(enc({}))).toBeNull();
  });
});

describe("M5 payloads", () => {
  it("parses TASK_STATE and rejects bad shapes", () => {
    const ts = { tasks: [{ id: "T08", steps: [true, false, false] }], active: "crate-b", carrying: false };
    expect(parseTaskState(enc(ts))).toEqual(ts);
    expect(parseTaskState(enc({ ...ts, carrying: "no" }))).toBeNull();
    expect(parseTaskState(enc({ ...ts, tasks: [{ id: "T08", steps: [1] }] }))).toBeNull();
  });

  it("parses STATE_VOYAGE within 0..100", () => {
    expect(parseVoyage(enc({ percent: 50 }))).toBe(50);
    expect(parseVoyage(enc({ percent: 101 }))).toBeNull();
    expect(parseVoyage(enc({ percent: 1.5 }))).toBeNull();
  });

  it("parses TASK_EFFECT", () => {
    expect(parseTaskEffect(enc({ station: "furnace" }))).toBe("furnace");
    expect(parseTaskEffect(enc({}))).toBeNull();
  });

  it("parses GAME_OVER", () => {
    const over = { winner: "saboteurs", reason: "x", roles: [{ id: "u1", name: "Ann", role: "saboteur" }] };
    expect(parseGameOver(enc(over))).toEqual(over);
    expect(parseGameOver(enc({ ...over, winner: "nobody" }))).toBeNull();
    expect(parseGameOver(enc({ ...over, roles: [{ id: "u1", name: "Ann", role: "pirate" }] }))).toBeNull();
  });
});

describe("M6 payloads", () => {
  it("encodes kill, vote and report requests", () => {
    expect(encodeTarget(3)).toBe('{"target":3}');
    expect(encodeTarget(-1)).toBe('{"target":-1}');
    expect(encodeReport(2)).toBe('{"body":2}');
  });

  it("parses MEETING_STATE with and without a result", () => {
    const voting = { phase: "voting", endsInMs: 90000, caller: 2, reason: "body", body: 1, dead: [1], voted: [0, 2] };
    expect(parseMeetingState(enc(voting))).toEqual(voting);
    const result = {
      ...voting,
      phase: "result",
      result: { ejected: 0, role: "saboteur", counts: [{ slot: 0, votes: 2 }], skip: 1 },
    };
    expect(parseMeetingState(enc(result))).toEqual(result);
    const noRole = { ...voting, phase: "result", result: { ejected: -1, counts: [], skip: 3 } };
    expect(parseMeetingState(enc(noRole))).toEqual(noRole);
    expect(parseMeetingState(enc({ ...voting, phase: "party" }))).toBeNull();
    expect(parseMeetingState(enc({ ...voting, dead: ["x"] }))).toBeNull();
  });
});

describe("M7 payloads", () => {
  it("encodes sabotage requests", () => {
    expect(encodeSabotage("S03")).toBe('{"kind":"S03"}');
    expect(encodeValve("valve-a", true)).toBe('{"station":"valve-a","hold":true}');
  });

  it("parses STATE_SABOTAGE", () => {
    expect(parseSabotageState(enc({ powerCut: true, boiler: null }))).toEqual({ powerCut: true, boiler: null });
    const b = { powerCut: false, boiler: { endsInMs: 45000, held: ["valve-a"] } };
    expect(parseSabotageState(enc(b))).toEqual(b);
    expect(parseSabotageState(enc({ powerCut: 1, boiler: null }))).toBeNull();
    expect(parseSabotageState(enc({ powerCut: false, boiler: { endsInMs: 1, held: [2] } }))).toBeNull();
  });
});
