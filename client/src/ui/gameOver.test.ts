import { describe, expect, it } from "vitest";
import { gameOverView } from "./gameOver";

const over = {
  winner: "sailors" as const,
  reason: "voyage",
  roles: [
    { id: "u1", name: "Ann", role: "saboteur" as const },
    { id: "u2", name: "Bob", role: "sailor" as const },
  ],
};

describe("gameOverView", () => {
  it("shows the winner, reason, every role and whether I won", () => {
    const v = gameOverView(over, "u2");
    expect(v.title).toBe("Sailors win!");
    expect(v.reason).toBe("The ship reached port.");
    expect(v.iWon).toBe(true);
    expect(v.players).toEqual([
      { name: "Ann", role: "Saboteur", isMe: false, saboteur: true },
      { name: "Bob", role: "Sailor", isMe: true, saboteur: false },
    ]);
    expect(gameOverView(over, "u1").iWon).toBe(false);
    expect(gameOverView(over, "zz").iWon).toBeNull();
  });
});
