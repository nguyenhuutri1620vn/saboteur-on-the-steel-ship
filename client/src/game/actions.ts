import type { Layout } from "../physics/layout";
import { GameConfig } from "../shared/gameConfig";
import type { SabotageState } from "../shared/protocol";
import type { BodyView, RemoteView } from "./driver";

/** What the context buttons look at each frame. */
export interface ActionContext {
  me: { x: number; z: number; level: string };
  ghost: boolean;
  saboteur: boolean;
  others: RemoteView[];
  bodies: BodyView[];
  bellUsed: boolean;
  meeting: boolean;
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function nearest<T extends { x: number; z: number; level: string }>(
  me: ActionContext["me"],
  items: T[],
  range: number,
): T | null {
  let best: T | null = null;
  let bestD = range;
  for (const it of items) {
    if (it.level !== me.level) continue;
    const d = dist(me, it);
    if (d <= bestD) {
      best = it;
      bestD = d;
    }
  }
  return best;
}

/** The body a living player can report right now (§8 "Report"). */
export function reportTarget(ctx: ActionContext): BodyView | null {
  if (ctx.ghost || ctx.meeting) return null;
  return nearest(ctx.me, ctx.bodies, GameConfig.reportRange);
}

/** Whether a living player stands at the bell with their bell unused (§9, R12). */
export function bellAvailable(ctx: ActionContext, layout: Layout): boolean {
  if (ctx.ghost || ctx.meeting || ctx.bellUsed) return false;
  const bell = layout.stations.find((s) => s.id === "bell");
  return !!bell && bell.level === ctx.me.level && dist(ctx.me, { x: bell.pos[0], z: bell.pos[1] }) <= layout.stationRadius;
}

/** The living player a saboteur can eliminate (range only; the server checks the rest). */
export function killTarget(ctx: ActionContext): RemoteView | null {
  if (!ctx.saboteur || ctx.ghost || ctx.meeting) return null;
  return nearest(
    ctx.me,
    ctx.others.filter((o) => !o.ghost),
    GameConfig.killRange,
  );
}

/** Stations that fix the active sabotages (S03 breakers, S01 valves). */
export function fixStations(sabotage: SabotageState): string[] {
  const out: string[] = [];
  if (sabotage.powerCut) out.push("breakers");
  if (sabotage.boiler) out.push("valve-a", "valve-b");
  return out;
}

/** The fix station a living player stands at, or null. */
export function fixStationAt(ctx: ActionContext, sabotage: SabotageState, layout: Layout): string | null {
  if (ctx.ghost || ctx.meeting) return null;
  for (const id of fixStations(sabotage)) {
    const st = layout.stations.find((s) => s.id === id);
    if (st && st.level === ctx.me.level && dist(ctx.me, { x: st.pos[0], z: st.pos[1] }) <= layout.stationRadius) return id;
  }
  return null;
}
