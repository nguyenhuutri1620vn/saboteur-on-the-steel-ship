import { describe, expect, it } from "vitest";
import {
  encodeInputMove,
  encodeLook,
  parseGameError,
  parseGameOver,
  parseGameRole,
  parseGameStarted,
  parseLobbyState,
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
  players: [{ id: "u1", name: "Ann" }],
};

describe("parseLobbyState", () => {
  it("accepts a valid payload", () => {
    expect(parseLobbyState(enc(good))).toEqual(good);
  });

  it("drops unknown fields", () => {
    const parsed = parseLobbyState(enc({ ...good, players: [{ id: "u1", name: "Ann", role: "x" }], extra: 1 }));
    expect(parsed?.players[0]).toEqual({ id: "u1", name: "Ann" });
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
    expect(parseSnapshot(enc("[7,3,2,0,-12000,2500,0,157,1,5,6,1,-314]"))).toEqual({
      tick: 7,
      ackSeq: 3,
      players: [
        { slot: 0, xMm: -12000, zMm: 2500, level: 0, headingCrad: 157 },
        { slot: 1, xMm: 5, zMm: 6, level: 1, headingCrad: -314 },
      ],
    });
  });
  it("rejects malformed snapshots", () => {
    for (const bad of ["{}", "[1,2]", "[1,2,1,0,0]", "[1,2,1,0,0,0,0,0.5]", '[1,2,0,"x"]']) {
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
    expect(parseGameStarted(enc({ players: [{ id: "u1", name: "Ann" }] }))).toEqual({ players: [{ id: "u1", name: "Ann" }] });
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
