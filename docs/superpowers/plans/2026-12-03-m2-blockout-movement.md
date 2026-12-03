# M2 Blockout Ship + Local Movement Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** After the host presses Start (or in a dev sandbox, `?sandbox=1`), each player walks their own character around a blockout ship with 3 spaces, using a floating joystick (left half) and swipe camera (right half) on phones, or WASD + mouse drag on desktop. A third-person camera follows and never clips through walls. Movement is **local only** in M2; M3 moves the same function to the server (Go port + parity test) and adds prediction.

**Spec:** RAW_REQUIREMENT §2 (spaces, connections), §10 (camera), §11 (controls), §15 "Movement and collision (MVP)"; CLAUDE.md netcode rules 3 (ship-local coordinates, shared movement function, fixed tick).

## Decisions taken without the owner (review these)

| # | Question | Decision |
| --- | --- | --- |
| D1 | Coordinates | Ship-local metres. +X toward the bow, +Z to starboard, Y up. Characters move on 2D levels (x, z); each level has a floor height. |
| D2 | Levels and spaces | Two levels: `deck` (floor y=0) and `hold` (floor y=-4). The bridge & engine room is an enclosed superstructure on the deck level (aft half); the space id comes from rectangles: `deck`, `bridge`, `hold`. |
| D3 | Connections (§2) | Deck↔Bridge: 2 door gaps (port and starboard walls). Deck↔Hold: cargo hatch (middle of deck) + bow ladder. Bridge↔Hold: one narrow stairway/pipe corridor at the forward end of the engine area. Outer staircase to the bridge roof: not in MVP (no roof level). Maintenance ducts: not in MVP. |
| D4 | How transitions work | Walking into a transition zone moves you to the other level at a fixed arrival point outside any zone (deterministic, so it predicts well in M3). No button press. |
| D5 | Collision | Circle (radius 0.35 m) vs axis-aligned wall boxes, resolved per axis, sub-stepped so a step never exceeds the radius. Pure function `stepMovement(state, input, dt, layout)`. |
| D6 | Speeds | Walk 2.2 m/s when the stick is pushed < 70%, run 4.5 m/s otherwise. Desktop: run by default, Shift walks. In `shared/gameConfig.ts`. |
| D7 | Simulation rate | Fixed 20 Hz tick (same as the server in M3); rendering interpolates between the last two ticks. |
| D8 | Layout file | `client/src/shared/shipLayout.json` is the source of truth. M3 adds a Go copy with a byte-equality test. |
| D9 | Visuals | Blockout boxes, merged per material (few draw calls). Bridge roof and deck underside are one-sided planes facing down so the camera sees in from above but they act as ceilings from inside. One directional light, no shadows yet. |
| D10 | Camera | Orbit behind the character, yaw from swipe/drag, pitch clamped 5°–45°, distance 4.5 m; raycast from the head toward the camera against walls/ceilings and pull in on hit. |
| D11 | Other players | Not shown in M2 (needs M3 netcode). |
| D12 | Dev sandbox | Dev builds only: `?sandbox=1` skips the server and drops you on the bridge, for movement testing on a phone. |

## Tasks

1. **Layout + movement (pure TS, TDD):** `shared/gameConfig.ts`, `shared/shipLayout.json`, `physics/layout.ts` (types, `spaceAt`, validation), `physics/movement.ts` (`stepMovement`) + tests: free move, walk/run speed, wall stop, sliding along a wall, corner, no tunnelling at high dt, door gap passable, transitions, spawn points valid (inside a space, not in a wall), every transition arrival is outside zones and walls. Commit.
2. **Input:** `input/joystick.ts` (nipplejs, left half, dynamic), `input/cameraSwipe.ts` (right half pointer drag), `input/keyboard.ts` (WASD/arrows, Shift), `input/inputState.ts` (pure combine + camera-relative rotation, tested). Commit.
3. **Rendering + loop:** `render/shipView.ts` (build meshes from layout), `render/character.ts`, `render/followCamera.ts` (pure camera math tested + raycast), `core/fixedLoop.ts` (accumulator, tested), `game/localGame.ts` (wires it, HUD line with current space), hook into the room "started" screen and `?sandbox=1`. Dispose everything on exit. Commit.
4. **Verify:** typecheck, lint, test, build; Playwright: sandbox loads, keyboard moves the character, space label changes when walking into the hold via the hatch; screenshot. Docs. Commit.
