import { describe, expect, it } from "vitest";
import { parseGameError, parseLobbyState } from "./protocol";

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
