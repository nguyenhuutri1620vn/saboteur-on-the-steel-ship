# Gritty steampunk art pass (characters + ship) — plan

**Goal:** replace the blockout capsule and boxes with procedural low-poly "gritty steampunk" art, within the mobile budget (≤150 draw calls, ≤150k triangles, 1 shadow light, 30 FPS on mid phones). Out of the MVP (final art was post-MVP): owner asked for it on 2026-12-10.

**Reference:** art preview artifact "Steel Mutiny Art" (stoker / deckhand / engineer, deck scene).

## Decisions

| # | Decision |
| --- | --- |
| D1 | **One character model for everyone** (owner's choice). Roles never change the look, so the model leaks nothing (CLAUDE.md rule 2). Proposed model: the **stoker** (goggled flat cap, leather apron, soot). |
| D2 | The only per-player difference is the slot colour (scarf, armband, cap band), as today. |
| D3 | Each character is **1 draw call**: one `SkinnedMesh` with 6 bones (root, hips→2 legs, shoulders→2 arms, head). Every vertex belongs 100 % to one bone ("rigid skinning"), so it is built in code, no Blender. ~1k triangles each. |
| D4 | Material: `MeshLambertMaterial` with vertex colours and flat shading (cheaper than Standard on phones). Slot colour baked into the vertex colours of a per-player geometry copy (≤10 copies). |
| D5 | Animation is purely visual: walk cycle (legs/arms swing, bob) driven by how far the rendered position moved this frame; idle breathing when still. Bodies (eliminated, R-body) use the same model lying down; ghosts keep the 35 % see-through look. |
| D6 | Ship: **layout and collision unchanged** (no `shipLayout.json` edit, no parity golden regen). Only `render/shipView.ts` changes how each `kind` is drawn. |
| D7 | No third-party assets (all procedural), so no `CREDITS.md` entry. |

## Animation, face and shine (owner request 2026-12-10)

| # | Decision |
| --- | --- |
| E1 | **Skeleton with joints:** root, pelvis, spine, head, and per side thigh → shin → foot, upper arm → forearm. Vertices near knees and elbows are split between two bones so joints bend smoothly. Still one `SkinnedMesh`. |
| E2 | **Smooth locomotion:** idle / walk / run blended by the measured on-screen speed (no hard switch), knees bend through the stride, damped turning, forward lean when running, slight lean into turns. Visual only: prediction and interpolation unchanged. |
| E3 | **Face via morph targets** (shape keys on the same mesh): eyelids (random blink every 2–6 s), brows (focused, worried), mouth (open/panting, gritted, shocked "O"). |
| E4 | **Emotions:** running → panting, determined brows. Doing a task → focused face + work gesture. Killed → shocked face, stumble and fall (~0.8 s), then the body lies with eyes closed. Idle → occasional look around. |
| E5 | **No leaks:** "doing a task" is shown only on **my own** character. The server does not send who is doing a task; adding it would let players tell real tasks from fake ones. The fall plays where a body appears, which clients already receive. |
| E6 | **Shine:** each character uses 2 materials (2 draw calls): matte cloth/skin/leather and shiny brass/steel (`MeshStandardMaterial`, metalness, a small environment map built once with `PMREMGenerator`). Ship brass and gauges use the shiny material too. Bloom is optional and deferred. |

Budget update: 10 characters + bodies ≤ 40 draw calls, ≤ 25k triangles.

D3 and D4 above are superseded by E1 and E6 (more bones, 2 materials).

## Ship restyle per kind (`render/shipView.ts`)

| Kind | Look | Cost |
| --- | --- | --- |
| floor deck / bridge / hold | weathered planks (deck), riveted dark steel plates (bridge), grimy plates (hold) | merged, + rivets as 1 `InstancedMesh` |
| wall | riveted steel plating with a darker base trim and seams | merged + shared rivet instances |
| rail | brass top rail + posts | rail merged, posts 1 `InstancedMesh` |
| machine | boiler drums with iron hoops, gauges, pipes; emissive furnace glow on the big one | merged per material |
| crate / shelf / table | banded wooden crates, iron-strapped shelves, wooden table | merged / instanced |
| mast | wooden mast with iron bands | merged |
| funnel (decor) | rusted banded smokestack + smoke puffs (1 `Points` draw call) | 2 draw calls |
| hull / sea | dark hull with a rivet line and rust streaks; sea unchanged | merged |

Lighting (`game/gameView.ts`): warmer dusk tone, same single shadow-casting sun; no extra real lights (lamps are emissive), so the power-cut sabotage darkness keeps working.

**Budget target:** ship ≤ 60 draw calls, ≤ 60k triangles; 10 characters + bodies ≤ 20 draw calls, ≤ 20k triangles. Checked on a phone with `?stats=1`.

## Files

- `client/src/render/character.ts` (+ `character.test.ts`): new builder; API stays `createCharacter(color) → { object, setGhost, dispose }`, plus `update(dt, moved)` and `setDown()`. Faces +X like today.
- `client/src/render/characterParts.ts`: the stoker geometry (cap, goggles, apron, scarf…).
- `client/src/game/gameView.ts`: call `update()` each frame for me/remotes, `setDown()` for bodies, lighting tweak.
- `client/src/render/shipView.ts` (+ `shipView.test.ts`): per-kind builders, instanced rivets/posts, smoke.

## Tests

- Character: exactly 1 mesh (1 draw call), triangles < 1500, ghost toggles opacity/depthWrite, `dispose()` frees geometry/material, walking moves the leg bones and standing still returns them.
- Ship: total mesh count (draw calls) and triangle count under the targets for the real layout; collidables still cover every wall box.
- Manual: `?sandbox=1` walk on desktop + phone with `?stats=1`; 3 tabs `?player=1..3` for remotes, ghosts, bodies, power cut.

## Order

Branch `feature/steampunk-art` from `develop` → character (+tests) → wire into gameView → ship kinds → lighting → budget check → screenshots for the owner.

## As implemented

- `render/characterModel.ts` (stoker geometry, 14 bones, 6 morph targets), `render/characterAnim.ts` (pure pose functions), `render/character.ts` (`place`, `setWorking`, `fall`). ~1.75k triangles, 2 draw calls per character.
- `gameView`: the sun is the single shadow-casting light; only characters cast, the ship receives. The shadow camera follows the local player. `scene.environment` comes from `RoomEnvironment` through `PMREMGenerator` and is dimmed during a power cut. Bodies already present when the view opens lie down without the fall.
- `TaskController.working()` drives my own work pose (also while holding a valve or resetting breakers).
- `render/shipView.ts`: per-kind builders (steel walls with seams, rust, rivets and lamps; brass rails with instanced posts; boiler with a flickering furnace door; cabinets with gauges and pipes; ventilators; banded crates; shelves with cargo; chart table; mast with crow's nest; planked deck; tiled bridge and hold floors with oil stains; hull side plates). The camera collides with one hidden merged box mesh. Measured: 8 draw calls and about 36k triangles for the ship; about 14 draw calls and 41k triangles on screen in the sandbox.
- `ShipView.setLamps(false)` during a power cut. The funnel in `effects.ts` is now a rusty banded smokestack.
- Colour jitter runs in sRGB: in linear space, dark colours clamped to black.
