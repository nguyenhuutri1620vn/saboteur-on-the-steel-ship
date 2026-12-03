import { InterpolationBuffer, ServerClock } from "../net/interpolation";
import { Predictor } from "../net/prediction";
import type { Room } from "../net/room";
import { SHIP_LAYOUT } from "../physics/layout";
import type { MoveState } from "../physics/movement";
import { GameConfig } from "../shared/gameConfig";
import { SnapshotFlag, type Snapshot } from "../shared/protocol";
import { blend, type BodyView, type GameDriver, type RemoteView } from "./driver";

const levelId = (index: number) => SHIP_LAYOUT.levels[index]?.id ?? "deck";

/**
 * Networked play: sends input every tick, predicts the local player and reconciles
 * with each snapshot; other players are interpolated ~100 ms in the past.
 */
export function createNetDriver(room: Room): GameDriver {
  const mySlot = room.mySlot;
  const spawn = SHIP_LAYOUT.spawns[Math.max(mySlot, 0) % SHIP_LAYOUT.spawns.length] ?? [0, 0];
  const predictor = new Predictor({ x: spawn[0], z: spawn[1], level: "deck", heading: 0 }, SHIP_LAYOUT);
  const buffer = new InterpolationBuffer();
  const clock = new ServerClock(1000 / GameConfig.tickHz);
  let prev: MoveState = predictor.state;
  let lastTick = 0;
  let ghosts = new Set<number>();
  let bodies: BodyView[] = [];

  const onSnapshot = (snap: Snapshot) => {
    lastTick = snap.tick;
    clock.onSnapshot(snap.tick, performance.now());
    const others = [];
    const nextGhosts = new Set<number>();
    const nextBodies: BodyView[] = [];
    for (const p of snap.players) {
      const state = { x: p.xMm / 1000, z: p.zMm / 1000, level: p.level, heading: p.headingCrad / 100 };
      if (p.flags & SnapshotFlag.BODY) {
        nextBodies.push({ slot: p.slot, x: state.x, z: state.z, level: levelId(p.level) });
        continue;
      }
      if (p.slot === mySlot) {
        predictor.reconcile(snap.ackSeq, { x: state.x, z: state.z, level: levelId(p.level) });
        continue;
      }
      if (p.flags & SnapshotFlag.GHOST) nextGhosts.add(p.slot);
      others.push({ slot: p.slot, state });
    }
    ghosts = nextGhosts;
    bodies = nextBodies;
    buffer.push(snap.tick, others);
  };
  room.events = { ...room.events, onSnapshot };

  return {
    tick(ix, iz, lookCrad, speedScale) {
      prev = predictor.state;
      const packet = predictor.apply(ix, iz, speedScale);
      room.sendInput(packet.seq, packet.ix, packet.iz, lookCrad);
    },
    me: (alpha) => blend(prev, predictor.state, alpha),
    others(nowMs) {
      const t = clock.renderTick(nowMs);
      const out: RemoteView[] = [];
      for (const slot of buffer.slots()) {
        const s = buffer.sample(slot, t);
        if (s) {
          out.push({
            slot,
            name: room.slots[slot]?.name ?? "?",
            x: s.x,
            z: s.z,
            level: levelId(s.level),
            heading: s.heading,
            ghost: ghosts.has(slot),
          });
        }
      }
      return out;
    },
    bodies: () => bodies,
    debug: () =>
      `tick ${lastTick} · visible ${buffer.slots().length} · pending ${predictor.pending} · corrections ${predictor.corrections}`,
    dispose() {
      room.events = { ...room.events, onSnapshot: undefined };
    },
  };
}
