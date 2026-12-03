import type { GameOver } from "../shared/protocol";
import { el } from "./dom";

const REASONS: Record<string, string> = {
  voyage: "The ship reached port.",
  ejected: "Every saboteur was thrown overboard.",
  parity: "The saboteurs now match the crew in number.",
};

export interface GameOverView {
  title: string;
  reason: string;
  /** Did the local player's side win? null if I am not in the role list. */
  iWon: boolean | null;
  players: { name: string; role: string; isMe: boolean; saboteur: boolean }[];
}

/** Pure view model for the results screen (§5 step 7: winner and every role). */
export function gameOverView(over: GameOver, myUserId: string): GameOverView {
  const me = over.roles.find((r) => r.id === myUserId);
  const winningRole = over.winner === "sailors" ? "sailor" : "saboteur";
  return {
    title: over.winner === "sailors" ? "Sailors win!" : "Saboteurs win!",
    reason: REASONS[over.reason] ?? "",
    iWon: me ? me.role === winningRole : null,
    players: over.roles.map((r) => ({
      name: r.name,
      role: r.role === "saboteur" ? "Saboteur" : "Sailor",
      isMe: r.id === myUserId,
      saboteur: r.role === "saboteur",
    })),
  };
}

/** Results overlay over the (frozen) game. `back` returns to the room screen. */
export function showGameOver(root: HTMLElement, over: GameOver, myUserId: string, back: () => void): () => void {
  const v = gameOverView(over, myUserId);
  const overlay = el(
    "div",
    { className: `overlay game-over ${over.winner}` },
    el(
      "div",
      { className: "panel" },
      el("h2", { textContent: v.title }),
      el("p", { className: "status", textContent: [v.reason, v.iWon === null ? "" : v.iWon ? "You won." : "You lost."].filter(Boolean).join(" ") }),
      el(
        "ul",
        { className: "players" },
        ...v.players.map((p) =>
          el(
            "li",
            { className: p.isMe ? "me" : "" },
            el("span", { textContent: p.name }),
            el("span", { className: p.saboteur ? "tags saboteur" : "tags", textContent: p.role }),
          ),
        ),
      ),
      el("button", { type: "button", className: "primary", textContent: "Back to room", onclick: () => back() }),
    ),
  );
  root.append(overlay);
  return () => overlay.remove();
}
