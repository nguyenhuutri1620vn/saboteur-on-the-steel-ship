# M8 Reconnect (R10), mobile polish (iOS), playtest deploy — plan

**Goal:** A 6-player playtest on real phones survives normal mobile life (screen lock, app switch, flaky 4G) and runs over the internet from the home machine.

**Spec:** `docs/RAW_REQUIREMENT_1.md` §15 (R10, "Runs on Chrome Android and Safari iOS"), milestone M8 in `_bmad-output/brainstorm-requirement-clarification/ideas.md` ("Mobile polish (iOS), deploy, 6-player playtest"), M6 plan C3 (reconnect deferred to M8).

## Part A: 30 s reconnect window (R10)

| # | Decision |
| --- | --- |
| A1 | A player whose session drops mid-match keeps their slot for 30 s (`rules.ReconnectTicks`). Their character stays where it was (no input = standing still), stays visible, and can still be eliminated or voted out. |
| A2 | If they rejoin within 30 s (same device id → same user id), they get the full catch-up (game started, role, tasks, voyage, ghost, meeting, sabotage), exactly like the existing "same account on a new session" path. |
| A3 | After 30 s: eliminated with no body (current M6 behaviour), removed from the sim, slot dropped, win check runs. |
| A4 | In a meeting, a disconnected player simply does not vote (same as not voting in time). |
| A5 | When the match ends and the room returns to the lobby, disconnected players are dropped (`rules.DropDisconnected`); the host is reassigned by the existing `Leave` logic. |
| A6 | `STATE_LOBBY` players get `connected: bool` (not hidden information). No UI uses it yet: the room screen only shows in the lobby phase, where disconnected players have already been dropped. |
| A8 | (found while implementing) `GAME_STARTED` on a rejoin now uses the slot list fixed at match start; before, it was rebuilt from the lobby, so names shifted after someone was dropped. A rejoin always gets `MEETING_STATE` ("ended" if none) so a missed meeting end closes the overlay; the role card is not shown again. |
| A7 | Client: on socket drop during a match → "Reconnecting…" banner (not full screen), retry every 2 s for up to 30 s (new socket, same device auth, `joinMatch(matchId)`). The match id is kept in `sessionStorage` so reloading the tab (iOS often kills background tabs) also rejoins. |

Files:
- `server/rules/lobby.go` (+test): `Disconnect`, `DropDisconnected` (already drafted), `ExpiredDisconnects(l, deadlines, tick)`.
- `server/match/handler.go`: `MatchLeave` mid-match → `Disconnect` + deadline; `MatchJoin` catch-up when a disconnected member returns; `MatchLoop` expires deadlines; game over → `DropDisconnected`. Handler tests for rejoin and expiry.
- `server/protocol` + `client/src/shared/protocol.ts`: `connected` field.
- `client/src/net/room.ts`, `connection.ts` (+tests): reconnect loop, `sessionStorage` resume; `client/src/ui`: reconnect banner, disconnected marker.

## Part B: mobile polish (iOS Safari + Chrome Android)

| # | Change |
| --- | --- |
| B1 | Screen Wake Lock (feature-checked) during a match so the phone does not sleep while standing still; re-acquire on `visibilitychange`. |
| B2 | Block page gestures that break play: pinch/double-tap zoom, pull-to-refresh, overscroll, long-press text selection/callout (`touch-action`, `overscroll-behavior`, `user-select`, `-webkit-touch-callout`). |
| B3 | Returning from background (`visibilitychange` → visible): if the socket is gone, start the A7 reconnect immediately. |
| B4 | "Rotate to landscape" hint in portrait during a match (no forced lock: iOS cannot lock orientation). |
| B5 | Dev-only perf overlay (`?stats=1`): FPS, draw calls, triangles from `renderer.info`, to check the 150 draw-call / 150k triangle budget on a phone. |
| B6 | Haptics when I am eliminated and when a meeting starts, behind a `navigator.vibrate` feature check (no-op on iOS). |
| B7 | (added) Silent-socket watchdog: mid-match, no server traffic for 4 s (snapshots are 20 Hz) → drop the socket and run the A7 reconnect. Checked every 1 s and on `visibilitychange`. This is how B3 is implemented, since iOS can kill a background WebSocket without a close event. |

As implemented: `client/src/core/device.ts` (wake lock, vibrate), `Room.checkAlive`, global touch CSS + `gesturestart` block, `.rotate-hint` (portrait + coarse pointer only), stats overlay hidden in production unless `?stats=1` (now also shows triangles).

## Part C: playtest deploy (home machine + Cloudflare Tunnel)

> **As implemented (changed):** no domain yet, and the Cloudflare quick tunnel could not connect (outbound port 7844 is blocked on the home network), so the playtest uses **ngrok** (free account, port 443). The client is served same-origin by an nginx `web` container (`infra/web/`) that also proxies `/v2` and `/ws` to Nakama (`VITE_NAKAMA_SAME_ORIGIN=true`), so one tunnel URL serves everything and Cloudflare Pages is not needed. `infra/playtest.sh [up|url|down]` generates `infra/playtest.env` (git-ignored, random keys, dev mode off), builds the client, starts the `playtest` compose profile and prints the ngrok URL. C4 (`docs/PLAYTEST.md`) is still to do after the first ngrok run.

| # | Change |
| --- | --- |
| C1 | `infra/docker-compose.yml`: `cloudflared` service behind a `tunnel` profile, pointing at `nakama:7350`. Ports 7349/7351 stay local only. |
| C2 | `infra/.env.example`: non-default `NAKAMA_SERVER_KEY`, `NAKAMA_HTTP_KEY`, console password, Postgres password, tunnel token; `STEELMUTINY_DEV_MODE=false` for playtests. `.env` stays git-ignored. |
| C3 | Client production build: `VITE_NAKAMA_HOST=<tunnel host>`, `VITE_NAKAMA_PORT=443`, `VITE_NAKAMA_SSL=true`; deploy `client/dist` to Cloudflare Pages. |
| C4 | `docs/PLAYTEST.md`: start/stop steps, the 6-phone checklist (iOS + Android, lock screen 10 s, switch apps, 3 matches in a row), and what to note after each match. |

## Order and checks
A (server rules → handler → client) → B → C. After each part: `go test ./... && go vet ./...`, `npm run typecheck && npm run lint && npm test`, then a manual run with `?player=1..3` (kill a tab, reopen within 30 s / after 30 s).
