import { describe, expect, it } from "vitest";
import { SHIP_LAYOUT } from "../physics/layout";
import { stepMovement, type MoveState } from "../physics/movement";
import { Predictor, quantizeAxis } from "./prediction";

const start: MoveState = { x: -12, z: -2.5, level: "deck", heading: 0 };
const step = (s: MoveState, ix: number, iz: number) => stepMovement(s, { x: ix / 100, z: iz / 100 }, 0.05, SHIP_LAYOUT);

describe("quantizeAxis", () => {
  it("rounds and clamps", () => {
    expect(quantizeAxis(0.123)).toBe(12);
    expect(quantizeAxis(-2)).toBe(-100);
    expect(quantizeAxis(1)).toBe(100);
  });
});

describe("Predictor", () => {
  it("applies input immediately with increasing sequence numbers", () => {
    const p = new Predictor(start, SHIP_LAYOUT);
    expect(p.apply(100, 0)).toEqual({ seq: 1, ix: 100, iz: 0, scale: 1 });
    expect(p.apply(100, 0).seq).toBe(2);
    expect(p.state).toEqual(step(step(start, 100, 0), 100, 0));
  });

  it("reconciling with an agreeing server changes nothing", () => {
    const p = new Predictor(start, SHIP_LAYOUT);
    p.apply(100, 0);
    p.apply(0, 100);
    p.apply(-50, 50);
    const predicted = p.state;
    const serverAfter1 = step(start, 100, 0);
    p.reconcile(1, serverAfter1);
    expect(p.state).toEqual(predicted);
    expect(p.pending).toBe(2);
    expect(p.corrections).toBe(0);
  });

  it("snaps to the server and replays unacknowledged inputs on disagreement", () => {
    const p = new Predictor(start, SHIP_LAYOUT);
    p.apply(100, 0);
    p.apply(100, 0);
    // Server says it dropped nothing but we were elsewhere (e.g. after a collision we did not see).
    const server = { x: -11, z: -2.5, level: "deck" };
    p.reconcile(1, server);
    expect(p.state.x).toBe(step({ ...server, heading: 0 }, 100, 0).x);
    expect(p.corrections).toBe(1);
  });

  it("replays each input with its own speed scale (carrying a shell)", () => {
    const p = new Predictor(start, SHIP_LAYOUT);
    p.apply(100, 0, 0.6);
    p.apply(100, 0, 1);
    const slow = stepMovement(start, { x: 1, z: 0 }, 0.05, SHIP_LAYOUT, 0.6);
    expect(p.state).toEqual(step(slow, 100, 0));
    p.reconcile(0, start);
    expect(p.corrections).toBe(0);
  });

  it("ignores acks for inputs already dropped", () => {
    const p = new Predictor(start, SHIP_LAYOUT);
    p.apply(100, 0);
    p.reconcile(1, step(start, 100, 0));
    p.reconcile(1, step(start, 100, 0));
    expect(p.pending).toBe(0);
    expect(p.corrections).toBe(0);
  });
});
