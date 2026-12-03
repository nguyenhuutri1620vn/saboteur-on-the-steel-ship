# M4 Roles + Server Visibility Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** At Start the server secretly assigns roles (1 saboteur, R12) and tells each player only their own role (saboteurs also learn teammates). From then on each snapshot only contains the players that recipient can see (R5).

**Spec:** RAW_REQUIREMENT §3 (roles secret), §10 (vision cone, server filtering), §13 security, §15 R5, R11, R12; CLAUDE.md rule 2.

## Decisions taken without the owner (review these)

| # | Question | Decision |
| --- | --- | --- |
| D1 | Cone direction | The **camera** direction, not the walking direction: the camera is the player's eyes in third person, and players need to look around while standing still. The client sends its camera yaw in every input: `INPUT_MOVE` becomes `[seq, ix, iz, look_crad]` (centiradians, −315..315). |
| D2 | What blocks line of sight | Walls/objects at least 1.5 m tall (`OccluderMinHeight`). Rails (1.1 m), tables and low crates do not. |
| D3 | "Same space" | Space ids from the layout rectangles: deck, bridge, hold. Someone standing in a bridge doorway is on the deck. |
| D4 | Ranges | Deck 18 m, bridge/hold 10 m, 120° cone, 2.5 m 360° bubble (R5). Constants in `server/visibility`. |
| D5 | Role message | `GAME_ROLE` (op 202), sent privately: `{"role":"sailor"\|"saboteur","teammates":[userId…]}`. Sailors always get `teammates: []`, so packet shapes match. |
| D6 | Dev forcing (R11) | Dev mode only: `GAME_START` may carry `{"saboteur":"<userId>"}`. The client sends the host's own id when the host's URL has `?saboteur=me`. Ignored in production. |
| D7 | Client reveal | Full-screen card for 4 s ("You are a SAILOR" teal / "You are a SABOTEUR" red + teammates), then gone. Nothing role-specific stays on the HUD (the red button arrives in M6). |
| D8 | Role assignment randomness | `crypto/rand`-seeded `math/rand/v2` in the handler; pure function takes `intn` for tests. |

## Tasks

1. `server/rules/roles.go` (+tests): `AssignRoles(userIDs, saboteurs, forced, intn) map[string]Role`. Commit.
2. `server/visibility` (+tests): `CanSee(viewer, target Observer, layout) bool` with space, bubble, range, cone, LOS (segment vs AABB, slab method). Commit.
3. Protocol + handler: `GAME_ROLE`, 4-field `INPUT_MOVE`, `SimPlayer.Look`, roles at start, filtered snapshots; tests incl. "a sailor's packets never contain the saboteur's role" and "hidden players are not in the snapshot". Client mirror. Commit.
4. Client: send look, parse `GAME_ROLE`, reveal card, `?saboteur=me`; E2E with Playwright (two players on opposite sides of a wall do not see each other; walking into view makes them appear). Commit.
