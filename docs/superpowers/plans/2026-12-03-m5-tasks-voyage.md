# M5 Tasks + Voyage Bar + Sailor Win Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Every player gets the 4 MVP tasks (R1). Walking up to a task station enables the Action button; it opens a small mini-game panel (never full screen). The server validates every completion (assignee, distance, minimum duration). Sailor completions fill the shared voyage bar (R2); at 100% the sailors win, everyone sees the winner and all roles, and the room returns to the lobby for the next match.

**Spec:** RAW_REQUIREMENT §4, §5 step 7, §6 (T01, T04, T08, T10 + task rules), §11 (Action button, task list top-left), §15 R1, R2, R8.

## Decisions taken without the owner (review these)

| # | Question | Decision |
| --- | --- | --- |
| D1 | Stations | Added to the shared layout JSON: `crows-nest` (T01, deck), `furnace` (T04, bridge), `crate-a/b/c` (T08, hold, any order), `ammo-store` (T10 step 1, hold) → `bow-turret` (T10 step 2, deck). Use radius 1.5 m; the server allows 2.0 m. |
| D2 | Mini-games | T01: tap 4 bright spots on a sea panel. T04: tap the shovel 5 times. T08: per crate, pick the code shown on the crate from 3 choices. T10: "Take shell" at the ammo store, "Load" at the turret. |
| D3 | Minimum durations (anti-cheat) | T01 2.0 s, T04 1.5 s, each T08 crate 1.0 s, each T10 step 1.0 s, measured on the server from TASK_START to TASK_COMPLETE. |
| D4 | Carrying a shell (T10) | Movement speed × 0.6 between the two steps. `stepMovement` gets a `speedScale` argument (Go and TS); the golden parity file is unchanged (scale 1). |
| D5 | Saboteur fake tasks (R8) | Identical list and mini-games; their private list advances so it looks real, but the voyage bar does not move and no visual effect is sent. |
| D6 | Visual tasks (§6) | T04 puffs smoke from the funnel, T10 swings the bow turret: `TASK_EFFECT` broadcast to everyone, only for sailors. |
| D7 | Voyage bar | `STATE_VOYAGE {"percent"}` broadcast on change; percent = floor(100 × completed sailor tasks / (sailors × 4)). |
| D8 | End of match | `GAME_OVER {"winner","reason","roles":[{id,name,role}]}` to everyone (roles are public once the match ends), then the room goes back to the lobby phase, so the host can start the next match right away. |
| D9 | Action button | Bottom-right, large. Enabled near a doable station. Same button for both roles. |

## Protocol additions

| Op | Name | Dir | Payload |
| --- | --- | --- | --- |
| 10 | TASK_START | C→S | `{"station"}` |
| 11 | TASK_CANCEL | C→S | `{}` |
| 12 | TASK_COMPLETE | C→S | `{"station"}` |
| 102 | STATE_VOYAGE | S→all | `{"percent"}` |
| 110 | TASK_STATE | S→one | `{"tasks":[{"id","steps":[bool…]}],"carrying"}` |
| 111 | TASK_EFFECT | S→all | `{"station"}` |
| 203 | GAME_OVER | S→all | `{"winner","reason","roles":[{"id","name","role"}]}` |

## Tasks

1. Layout stations + `speedScale` (TS + Go, tests, golden unchanged). Commit.
2. `server/rules/tasks.go` (task defs, start/complete validation, voyage percent, sailor-voyage win) + tests. Commit.
3. Handler: task messages, distance checks, private TASK_STATE, voyage broadcast, effects, GAME_OVER + back to lobby; tests (incl. saboteur cannot move the bar, too-fast completion rejected, too-far rejected). Commit.
4. Client: protocol mirror, task HUD + voyage bar, Action button, mini-game panel (4 games), effects (smoke, turret), game-over screen → room screen. E2E. Commit.
