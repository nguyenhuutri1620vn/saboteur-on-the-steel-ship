# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

**Steel Mutiny** (VI: *Nổi Loạn Tàu Thép*): a 3D third-person social deduction web game for 6–10 online players in a mobile browser. The setting is a steam-powered warship with 3 spaces: the open deck, the bridge & engine room, and the cargo hold. Sailors complete tasks to bring the ship to port; 1–2 saboteurs secretly cause sabotages and eliminate other players.

- **Full requirements:** `docs/RAW_REQUIREMENT_1.md`. This is the single source of truth for game rules.
- Read `docs/RAW_REQUIREMENT_1.md` before working on any gameplay feature. If a requirement is unclear or contradictory, **ask**; do not guess.
- The project owner is a backend engineer (mainly Go) who is new to game development. Briefly explain graphics and netcode concepts the first time they come up.
- Reply to the user in Vietnamese. Code, identifiers and commit messages are in English.

## Tech stack

| Layer | Technology |
| --- | --- |
| Client | TypeScript (strict), Vite, Three.js, `nipplejs`, `@heroiclabs/nakama-js`, `livekit-client` (no physics engine in the MVP; see Netcode) |
| Server | Nakama, match logic written with the Go runtime (`.so` plugin) |
| Database | PostgreSQL (managed by Nakama) |
| Voice | Self-hosted LiveKit (not in the MVP) |
| Infrastructure | Docker Compose; playtests on a home machine in Vietnam via Cloudflare Tunnel; production on Oracle Cloud Always Free, Singapore (ARM64) |
| Client hosting | Cloudflare Pages or GitHub Pages |

Every library and service must be **free**. Do not add paid dependencies or SaaS that require a credit card without asking first.

## Repository layout

```
.
├── CLAUDE.md
├── docs/
│   └── RAW_REQUIREMENT_1.md # game rules (single source of truth)
├── CREDITS.md               # source and license of every third-party asset
├── client/                  # the browser game
│   ├── index.html
│   ├── public/assets/       # optimized .glb, textures, audio
│   └── src/
│       ├── main.ts          # bootstrap, "Enter game" button (unlocks audio/mic on iOS)
│       ├── core/            # game loop, time, events
│       ├── game/            # in-match orchestration (wires input, simulation, rendering)
│       ├── render/          # scene, third-person camera, lighting, vision cone
│       ├── physics/         # shared 2D movement + collision (mirrors server/movement)
│       ├── input/           # nipplejs joystick, camera swipe, desktop keyboard
│       ├── net/             # Nakama client, opcodes, prediction, interpolation
│       ├── ship/            # the 3 spaces, connections, interactables
│       ├── tasks/           # task mini-games (T01…T13)
│       ├── sabotage/        # sabotage UI (S01…S08)
│       ├── meeting/         # meetings, discussion, voting
│       ├── ui/              # HUD, lobby, results screen
│       └── shared/          # types and constants shared with the server
├── server/                  # Go module for Nakama
│   ├── go.mod
│   ├── main.go              # InitModule: registers the match handler and RPCs
│   ├── match/               # match handler: match state, tick, game rules
│   ├── rules/               # role assignment, win conditions, tasks, sabotages (pure functions, easy to test)
│   ├── visibility/          # per-player visibility filtering
│   └── protocol/            # opcodes and payloads, mirrored in client/src/shared
├── infra/
│   ├── docker-compose.yml   # nakama + postgres (+ livekit after the MVP)
│   └── nakama/local.yml
└── art/                     # .blend source files, not part of the build
```

## Common commands

```bash
# Server: build the Go plugin and run Nakama + Postgres (works without infra/.env)
cd infra && docker compose up --build -d
# Check the plugin is loaded
curl -s "http://127.0.0.1:7350/v2/rpc/healthcheck?http_key=defaulthttpkey&unwrap" -d '{}'
# Nakama console: http://localhost:7351 (admin / localconsole in dev)

# Client: install with npm 11 (npm 10 crashes resolving peer deps), then run the dev server
cd client && npx npm@11 install && npm run dev -- --host
# Desktop: http://localhost:5180. Phone on the same Wi-Fi: http://<mac-lan-ip>:5180
# Several players on one computer (dev builds only): open tabs with ?player=1, ?player=2, ...
# Walk the ship without a server (dev builds only): http://localhost:5180/?sandbox=1
# Force the host to be the saboteur (dev server + dev build only): add &saboteur=me to the host's URL
# Dev mode (STEELMUTINY_DEV_MODE=true in infra/nakama/local.yml) lets a room start with 2 players.
# (fixed port, strictPort: Vite fails instead of silently switching). The client reaches Nakama on the same host.

# Checks
cd client && npm run typecheck && npm run lint && npm test
cd server && go test ./... && go vet ./...

# After changing movement or the ship layout (keep Go and TS in lockstep):
cp client/src/shared/shipLayout.json server/movement/ship_layout.json
cd server && go test ./movement -run TestParityGolden -update   # regenerates client/src/shared/movementGolden.json
cd client && npm test                                            # TS must reproduce the golden file exactly
```

Update this section when new scripts are added.

## Architecture rules (mandatory)

### 1. The server decides everything
- All gameplay state lives in the Nakama match handler: roles, authoritative positions, tasks, sabotages, eliminations, votes, the voyage bar, win conditions.
- Clients only send **input** (joystick direction, button presses, interaction requests) and render the state the server sends back.
- The server validates every request: distance, cooldown, correct role, correct match phase. Invalid requests are dropped and logged; they must never crash the match.

### 2. Never leak hidden information
- **Never send other players' roles** to a client. Only send each player their own role; saboteurs learn their teammates.
- **Visibility filtering** in `server/visibility`: only send the positions of players the client can see (same space, inside the vision cone, not occluded by walls, lit).
- A saboteur's fake task list must look identical to a real one on the client.
- When writing network code, always ask: "If someone read this packet, would they learn something they shouldn't?"

### 3. Netcode
- Server tick: **20 Hz**. Client renders at up to 60 FPS.
- **Client prediction** for the local player: apply input immediately, keep an input history with sequence numbers, and when server state arrives, reconcile and replay unacknowledged inputs.
- **Interpolation** for other players: render ~100 ms in the past, interpolating between 2 snapshots.
- Character positions are in **ship-local coordinates**, not world coordinates. Ship rocking is a visual effect only.
- Use the same movement function on client and server (same speed, same collision) so prediction matches. It is a simple 2D collision function over a shared ship layout JSON, written in both Go and TS; a parity test must compare the results for the same input sequence. Do not run a physics engine on the server.
- Keep realtime payloads small: quantized integers or flat number arrays, not nested JSON every tick.

### 4. Protocol
- All opcodes and payload shapes are defined in **one place** per side: `server/protocol` and `client/src/shared/protocol.ts`. The two must match. Changing one side means changing the other in the same change.
- Group opcode names by prefix: `INPUT_*`, `STATE_*`, `TASK_*`, `SABOTAGE_*`, `KILL_*`, `MEETING_*`, `VOTE_*`, `GAME_*`.

### 5. Game rules are pure functions
- Logic in `server/rules` does not depend on Nakama: it takes state + an event and returns the new state. This keeps it unit-testable.
- Every win condition, role assignment and cooldown must have tests.

## Working with Nakama (Go)

- The Go plugin must be built with **the exact Go version and the exact `nakama-common` version** used by the Nakama release in use. Build it with the `heroiclabs/nakama-pluginbuilder` image using the same tag as the `heroiclabs/nakama` image, otherwise the plugin will fail to load.
- Production runs on ARM64 (Oracle Ampere): check that images support `linux/arm64` and build the plugin for the right architecture.
- The match handler implements `MatchInit`, `MatchJoinAttempt`, `MatchJoin`, `MatchLeave`, `MatchLoop`, `MatchTerminate`, `MatchSignal`. Set the tick rate to 20 in `MatchInit`.
- Never block inside `MatchLoop`: no network calls, no heavy database queries.
- Send messages to selected recipients (`BroadcastMessage` with a presence list) to support visibility filtering; never broadcast sensitive data to the whole room.

## Working on the client (Three.js on mobile)

- **Performance budget:** ≤ 150 draw calls, ≤ 150k on-screen triangles, at most 1 shadow-casting light, target 30 FPS on mid-range phones. Merge static meshes, use `InstancedMesh` for repeated objects (crates, pipes, rivets).
- Cap `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))`.
- `dispose()` geometries, materials and textures when switching scenes to avoid memory leaks.
- Assets use **GLB**, compressed with Draco or Meshopt, KTX2 textures where possible.
- **iOS Safari:**
  - Only enable audio, microphone and fullscreen after a user tap (the "Enter game" button).
  - No Vibration API: always feature-check before vibrating.
  - Respect safe areas (`env(safe-area-inset-*)`) in the HUD.
- Third-person camera: raycast from the character to the camera so it never clips through walls.
- Task mini-game screens **must not cover the whole screen**.
- Saboteurs and sailors must have an identical HUD, differing only by the red button.

## Assets and licensing

- Prefer **CC0** assets (Kenney, Quaternius, Poly Pizza). CC-BY assets must be credited in `CREDITS.md` and on the in-game Credits screen. **Do not use** non-commercial (NC) assets.
- Every third-party asset added to the repo needs a line in `CREDITS.md`: name, author, link, license.
- Do not use names, art, sounds or maps from Among Us or any other copyrighted game.

## Workflow

- Work in **small, runnable steps**. Before coding a large feature, write a short plan (which files, what changes, what tests) and wait for confirmation.
- Follow the MVP order in `docs/RAW_REQUIREMENT_1.md` section 15. Do not build features outside the MVP unless asked.
- For every gameplay change: update tests in `server/rules`; if a game rule changes, remind the owner to update `docs/RAW_REQUIREMENT_1.md`.
- Before reporting work as done: run typecheck, lint and tests for the parts you changed.
- Put gameplay constants (speeds, cooldowns, radii) in a shared config file; never hard-code them in scattered places.
- Never commit `.env` files, API keys, or Nakama or LiveKit secrets.
