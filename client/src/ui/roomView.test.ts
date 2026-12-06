import { describe, expect, it } from "vitest";
import type { LobbyState } from "../shared/protocol";
import { roomViewModel } from "./roomView";

const base: LobbyState = {
  code: "ABC234",
  phase: "lobby",
  hostId: "u1",
  minPlayers: 2,
  maxPlayers: 10,
  players: [{ id: "u1", name: "Ann", connected: true }],
};

describe("roomViewModel", () => {
  it("host alone cannot start and sees how many are missing", () => {
    const v = roomViewModel(base, "u1");
    expect(v).toMatchObject({ isHost: true, canStart: false, hint: "Waiting for 1 more player" });
    expect(v.players).toEqual([{ name: "Ann", isHost: true, isMe: true }]);
    expect(v.countLabel).toBe("1 / 10 players (need 2)");
  });

  it("host can start with enough players", () => {
    const s = { ...base, players: [...base.players, { id: "u2", name: "Bob", connected: true }] };
    expect(roomViewModel(s, "u1")).toMatchObject({ canStart: true });
  });

  it("guest never can start", () => {
    const s = { ...base, players: [...base.players, { id: "u2", name: "Bob", connected: true }] };
    const v = roomViewModel(s, "u2");
    expect(v).toMatchObject({ isHost: false, canStart: false, hint: "Waiting for the host to start" });
    expect(v.players[1]).toEqual({ name: "Bob", isHost: false, isMe: true });
  });

  it("pluralizes missing players", () => {
    expect(roomViewModel({ ...base, minPlayers: 6 }, "u1").hint).toBe("Waiting for 5 more players");
  });

  it("cannot start once started", () => {
    const s: LobbyState = { ...base, phase: "started", players: [...base.players, { id: "u2", name: "Bob", connected: true }] };
    expect(roomViewModel(s, "u1").canStart).toBe(false);
  });
});
