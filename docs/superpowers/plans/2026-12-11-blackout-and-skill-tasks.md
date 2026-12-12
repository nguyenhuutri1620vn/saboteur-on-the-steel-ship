# Blackout over the whole ship + skill-based tasks

Owner request (2026-12-11): the saboteur can make it dark "like Among Us lights", and tasks
must take longer and need dexterity. Approach A approved: rebuild each mini-game as a
skill game with misses/penalties, and raise the server minimum time per task.

## Part 1: Blackout (S03 extended to the deck)

- S03 "Power cut" now darkens the deck too: night sky, dark fog, ship lamps off. Changes
  RAW_REQUIREMENT R6 ("Deck unaffected") → owner must update the doc.
- Vision radius during the power cut (server-filtered, `rules.VisionRanges`):
  | | Interior | Deck |
  |---|---|---|
  | Sailor | 3.5 m (unchanged) | 6 m |
  | Saboteur | 7 m (unchanged) | 10 m |
- `visibility.CanSeeRange(viewer, target, layout, interior, deck)` takes both limits.
- Client: fog range per space and role, night colours for sky/fog/sun/hemi, a small
  non-shadow warm "hand lantern" point light on the local player while dark (a flashlight,
  §3 "only flashlights remain"). Ghosts keep full vision.

## Part 2: Skill tasks (~6–12 s for a skilled player)

| Task | Game | Miss |
|---|---|---|
| T01 crow's nest | Reefs surface in the waves for ~1.1 s then sink; tap 5. Whitecaps are decoys. | Decoy tap: −1 (min 0) |
| T04 furnace | A needle sweeps the draught gauge; tap while it is in the green zone, 5 times. The zone shrinks a little each hit. | Miss: −1 (coal spills) |
| T08 crate | Turn 3 dials (A–Z/2–9 wheel, ▲/▼) so the lock shows the manifest code. | — (precision) |
| T10 ammo store | Drag the shell along a narrow S-shaped channel; touching the wall drops it back to the start. | Back to start |
| T10 bow turret | Ram rhythm: tap when the breech marker lines up, 3 times. | Miss resets that hit |
| S03 breakers | Panel lights flash an order of 5; flip in that order. Wrong flip resets all. | Reset (~5 s total, kept short so the saboteur isn't too favoured) |

Server minimum time per step (20 Hz ticks), mirrored in `client/src/tasks/taskDefs.ts`:
T01 120 (6 s), T04 100 (5 s), T08 60 per crate (3 s), T10 60 per step (3 s).

Pure logic lives in `client/src/tasks/skillGames.ts` (gauge, reef spawner, dial wheel,
channel hit test, breaker sequence) so it is unit tested without DOM.

## Files
- server/rules/tasks.go, tasks_test.go: MinTicks.
- server/rules/sabotage.go, sabotage_test.go: `VisionRanges`.
- server/visibility/visibility.go, visibility_test.go: deck range param.
- server/match/handler.go: use both ranges.
- client/src/shared/gameConfig.ts: deck power-cut ranges.
- client/src/tasks/skillGames.ts (+test), miniGames.ts, taskDefs.ts, style.css.
- client/src/game/gameView.ts: deck darkness + lantern.

## As implemented (2026-12-11)
- Darkness fades in over ~0.5 s on the client; the server filter switches at once.
- Lantern: one non-shadow PointLight (always in the scene, intensity 0 by day) held 1.2 m
  ahead of the player, 0.6 m above head height.
- T08 became three rolling reels (stop each on the manifest digit) instead of ▲/▼ dials:
  it needs timing, not just tapping. Crate codes are now 3 digits.
- Dev preview: `?sandbox=1&dark=1` starts the sandbox in a power cut.
- Sandbox check (desktop): deck night + lantern, interior dark; every mini-game was
  mounted and solved by script; wall touch resets the shell; 14 draws / 41k tris.
