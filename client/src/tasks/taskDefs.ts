import type { Layout, Station } from "../physics/layout";
import type { TaskState } from "../shared/protocol";

/**
 * Client mirror of server/rules/tasks.go MVPTasks (RAW_REQUIREMENT §6). The server is
 * the authority; this only drives the HUD, the Action button and the mini-games.
 */
export interface TaskDef {
  id: string;
  name: string;
  steps: string[];
  ordered: boolean;
  /** Server minimum time per step (ms); the client never completes sooner. */
  minMs: number;
}

export const TASKS: TaskDef[] = [
  { id: "T01", name: "Watch for reefs", steps: ["crows-nest"], ordered: false, minMs: 2000 },
  { id: "T04", name: "Stoke the furnace", steps: ["furnace"], ordered: false, minMs: 1500 },
  { id: "T08", name: "Check the cargo", steps: ["crate-a", "crate-b", "crate-c"], ordered: false, minMs: 1000 },
  { id: "T10", name: "Load the bow turret", steps: ["ammo-store", "bow-turret"], ordered: true, minMs: 1000 },
];

/** Margin over the server minimum so network jitter never makes a completion "too fast". */
export const COMPLETE_MARGIN_MS = 200;

export const STATION_ACTIONS: Record<string, string> = {
  "crows-nest": "Keep watch",
  furnace: "Stoke furnace",
  "crate-a": "Check crate",
  "crate-b": "Check crate",
  "crate-c": "Check crate",
  "ammo-store": "Take shell",
  "bow-turret": "Load turret",
};

export function taskForStation(station: string): TaskDef | undefined {
  return TASKS.find((t) => t.steps.includes(station));
}

export function emptyTaskState(): TaskState {
  return { tasks: TASKS.map((t) => ({ id: t.id, steps: t.steps.map(() => false) })), active: "", carrying: false };
}

/** Whether `station` is an unfinished step the player may do now (mirror of PlayerTasks.Doable). */
export function isDoable(state: TaskState, station: string): boolean {
  const def = taskForStation(station);
  const entry = def && state.tasks.find((t) => t.id === def.id);
  if (!def || !entry) return false;
  const si = def.steps.indexOf(station);
  if (entry.steps[si]) return false;
  return !def.ordered || entry.steps.slice(0, si).every(Boolean);
}

/** The closest doable station within the layout's station radius, or null. */
export function nearestDoable(
  state: TaskState,
  layout: Layout,
  me: { x: number; z: number; level: string },
): Station | null {
  let best: Station | null = null;
  let bestD = layout.stationRadius;
  for (const s of layout.stations) {
    if (s.level !== me.level || !isDoable(state, s.id)) continue;
    const d = Math.hypot(s.pos[0] - me.x, s.pos[1] - me.z);
    if (d <= bestD) {
      best = s;
      bestD = d;
    }
  }
  return best;
}

export interface TaskLine {
  id: string;
  label: string;
  done: boolean;
}

/** HUD lines: "Check the cargo (1/3)", "Load the bow turret: take a shell". */
export function taskLines(state: TaskState): TaskLine[] {
  return TASKS.map((def) => {
    const steps = state.tasks.find((t) => t.id === def.id)?.steps ?? def.steps.map(() => false);
    const n = steps.filter(Boolean).length;
    const done = n === def.steps.length;
    let label = def.name;
    if (!done && def.steps.length > 1) {
      label += def.ordered ? (n === 0 ? ": take a shell" : ": load it at the bow") : ` (${n}/${def.steps.length})`;
    }
    return { id: def.id, label, done };
  });
}

/** Sandbox only: applies a completion locally (the server does this in online play). */
export function completeLocally(state: TaskState, station: string): TaskState {
  if (!isDoable(state, station)) return state;
  const def = taskForStation(station)!;
  const tasks = state.tasks.map((t) =>
    t.id === def.id ? { id: t.id, steps: t.steps.map((d, i) => d || def.steps[i] === station) } : t,
  );
  const t10 = tasks.find((t) => t.id === "T10");
  return { tasks, active: "", carrying: !!t10 && t10.steps[0] === true && t10.steps[1] === false };
}
