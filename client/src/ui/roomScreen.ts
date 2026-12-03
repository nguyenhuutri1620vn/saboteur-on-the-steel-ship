import type { Room } from "../net/room";
import { el } from "./dom";
import { roomViewModel } from "./roomView";

export interface RoomScreenActions {
  leave(): void;
  reload(): void;
  /** The host started the game: the caller swaps this screen for the game. */
  started(): void;
}

/** The room (pre-game) screen: invite code, player list, Start / Leave. Returns an unmount function. */
export function mountRoomScreen(
  root: HTMLElement,
  room: Room,
  actions: RoomScreenActions,
  /** Dev only (R11): user id to force as saboteur when this host starts. */
  forceSaboteur?: string,
): () => void {
  const code = el("div", { className: "invite-code" });
  const count = el("p", { className: "muted" });
  const list = el("ul", { className: "players" });
  const hint = el("p", { className: "status" });
  const start = el("button", { type: "button", className: "primary", textContent: "Start" });
  const leave = el("button", { type: "button", textContent: "Leave" });

  const panel = el(
    "div",
    { className: "panel room" },
    el("p", { className: "muted", textContent: "Invite code" }),
    code,
    count,
    list,
    hint,
    el("div", { className: "row" }, leave, start),
  );
  const overlay = el("div", { className: "overlay" }, panel);
  root.append(overlay);

  const render = () => {
    const state = room.lastState;
    if (!state) {
      hint.textContent = "Joining…";
      start.hidden = true;
      return;
    }
    const v = roomViewModel(state, room.myUserId);
    code.textContent = v.code;
    count.textContent = v.countLabel;
    list.replaceChildren(
      ...v.players.map((p) =>
        el(
          "li",
          { className: p.isMe ? "me" : "" },
          el("span", { textContent: p.name }),
          el("span", { className: "tags", textContent: [p.isHost ? "host" : "", p.isMe ? "you" : ""].filter(Boolean).join(" · ") }),
        ),
      ),
    );
    hint.textContent = v.hint;
    hint.dataset.state = "";
    start.hidden = !v.isHost;
    start.disabled = !v.canStart;
  };

  const showStarted = () => actions.started();

  room.events = {
    onLobbyState: render,
    onGameStarted: showStarted,
    onError: (e) => {
      hint.textContent = e.message;
      hint.dataset.state = "error";
    },
    onDisconnect: () => {
      panel.replaceChildren(
        el("h2", { textContent: "Disconnected" }),
        el("p", { className: "status", textContent: "Lost connection to the game server." }),
        el("button", { type: "button", className: "primary", textContent: "Reload", onclick: () => actions.reload() }),
      );
    },
  };

  start.addEventListener("click", () => {
    start.disabled = true;
    room.requestStart(forceSaboteur).catch((err: unknown) => {
      console.warn("start failed", err);
      render();
    });
  });
  leave.addEventListener("click", () => actions.leave());

  if (room.started) queueMicrotask(showStarted);
  else render();
  return () => {
    room.events = {};
    overlay.remove();
  };
}
