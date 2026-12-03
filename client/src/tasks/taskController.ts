import type { Layout } from "../physics/layout";
import { GameConfig } from "../shared/gameConfig";
import type { TaskState } from "../shared/protocol";
import { el } from "../ui/dom";
import { mountMiniGame, type MiniGame } from "./miniGames";
import {
  COMPLETE_MARGIN_MS,
  STATION_ACTIONS,
  completeLocally,
  emptyTaskState,
  isDoable,
  nearestDoable,
  taskForStation,
  taskLines,
} from "./taskDefs";

/** Where task requests go: the server in online play, a local mirror in the sandbox. */
export interface TaskLink {
  start(station: string): void;
  cancel(): void;
  complete(station: string): void;
}

/** Walking this far past the station radius closes the open mini-game. */
const LEAVE_MARGIN = 0.3;

export interface TaskController {
  /** Task list for the top-left HUD. */
  list: HTMLElement;
  /** The big Action button (bottom-right). */
  action: HTMLButtonElement;
  /** Authoritative state from the server (TASK_STATE). */
  setState(state: TaskState): void;
  /** Called every frame with the rendered local position. */
  update(me: { x: number; z: number; level: string }, nowMs: number): void;
  /** Movement speed multiplier for the next input (slow while carrying a shell). */
  speedScale(): number;
  /** Stations that should show a marker (doable for me). */
  doableStations(): string[];
  dispose(): void;
}

export function createTaskController(panelRoot: HTMLElement, link: TaskLink, layout: Layout): TaskController {
  let state = emptyTaskState();
  const list = el("ul", { className: "hud-tasks" });
  const action = el("button", { type: "button", className: "hud-action", textContent: "Action", disabled: true });
  let near: string | null = null;
  let open: { station: string; game: MiniGame; startedMs: number; solved: boolean } | null = null;
  let completeTimer = 0;

  const renderList = () => {
    list.replaceChildren(
      ...taskLines(state).map((l) => el("li", { className: l.done ? "done" : "", textContent: l.label })),
    );
  };
  renderList();

  const close = (sendCancel: boolean) => {
    if (!open) return;
    window.clearTimeout(completeTimer);
    if (sendCancel && !open.solved) link.cancel();
    open.game.dispose();
    open = null;
  };

  const sendComplete = (station: string) => {
    link.complete(station);
    // Optimistic: the server's TASK_STATE confirms (or corrects) this shortly.
    state = completeLocally(state, station);
    renderList();
    close(false);
  };

  action.addEventListener("click", () => {
    if (!near || open) return;
    const station = near;
    link.start(station);
    const startedMs = performance.now();
    const game = mountMiniGame(panelRoot, station, {
      solved: () => {
        if (!open) return;
        open.solved = true;
        game.showDone();
        const minMs = (taskForStation(station)?.minMs ?? 0) + COMPLETE_MARGIN_MS;
        const wait = Math.max(0, startedMs + minMs - performance.now());
        completeTimer = window.setTimeout(() => sendComplete(station), wait);
      },
      cancel: () => close(true),
    });
    open = { station, game, startedMs, solved: false };
  });

  return {
    list,
    action,
    setState(next) {
      state = next;
      renderList();
      if (open && !open.solved && !isDoable(state, open.station)) close(false);
    },
    update(me) {
      if (open) {
        const st = layout.stations.find((s) => s.id === open!.station);
        const far =
          !st || st.level !== me.level || Math.hypot(st.pos[0] - me.x, st.pos[1] - me.z) > layout.stationRadius + LEAVE_MARGIN;
        if (far) close(true);
      }
      const n = nearestDoable(state, layout, me)?.id ?? null;
      if (n !== near) {
        near = n;
        action.textContent = n ? (STATION_ACTIONS[n] ?? "Use") : "Action";
      }
      action.disabled = !near || open !== null;
    },
    speedScale: () => (state.carrying ? GameConfig.carrySpeedScale : 1),
    doableStations: () => layout.stations.filter((s) => isDoable(state, s.id)).map((s) => s.id),
    dispose() {
      close(false);
      list.remove();
      action.remove();
    },
  };
}
