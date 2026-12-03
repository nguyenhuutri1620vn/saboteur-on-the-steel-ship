import { SHIP_LAYOUT } from "../physics/layout";
import { stepMovement, type MoveState } from "../physics/movement";
import { GameConfig } from "../shared/gameConfig";
import { blend, type GameDriver } from "./driver";

/** Dev sandbox: the local player alone, no server. */
export function createLocalDriver(spawnIndex: number): GameDriver {
  const spawn = SHIP_LAYOUT.spawns[spawnIndex % SHIP_LAYOUT.spawns.length] ?? [0, 0];
  let prev: MoveState = { x: spawn[0], z: spawn[1], level: "deck", heading: 0 };
  let curr = prev;
  return {
    tick(ix, iz, _look, speedScale) {
      prev = curr;
      curr = stepMovement(curr, { x: ix / 100, z: iz / 100 }, 1 / GameConfig.tickHz, SHIP_LAYOUT, speedScale);
    },
    me: (alpha) => blend(prev, curr, alpha),
    others: () => [],
    bodies: () => [],
    debug: () => "sandbox",
    dispose() {},
  };
}
