# RAW_REQUIREMENT — Steel Mutiny (VI: Nổi Loạn Tàu Thép)

> Source requirements for the game. Origin: the "Game Rules & How to Play" document (version 2026-12-02).
> Any change to the game rules must be made in this file first, before changing code.

---

## 1. Product overview

| Item | Requirement |
| --- | --- |
| Pitch | A steam-powered warship must cross the sea to a safe port, but among the crew are saboteurs who want to sink it. |
| Genre | Social deduction, co-op with traitors |
| Players | 6–10 players per room, 1–2 saboteurs |
| Match length | 12–18 minutes |
| Platform | **Web game running in a mobile browser** (Chrome Android, Safari iOS); desktop is playable but not a priority |
| Distribution | A single link, installable as a PWA ("Add to Home Screen"). No app store release. |
| Accounts | None: players enter a display name and join with a room code (anonymous device auth) |
| Camera | 3D third-person, camera behind the character |
| Art style | Stylized low-poly 3D; oil-lamp lighting, steam; brass, dark steel, orange and teal palette |
| Audience | Groups of friends and couples playing together via an invite code |
| Cost | All tools and infrastructure are free |

---

## 2. The ship: 3 spaces

| Space | Contents | Atmosphere | Role in gameplay |
| --- | --- | --- | --- |
| Open deck | Bow and stern gun turrets, crow's nest, cargo crane, lifeboat, small ammo-loading room | Wide, long sight lines; rain, waves, fog, day and night | Hard to act unseen; bad weather creates openings; bodies can be pushed overboard |
| Bridge & engine room | Helm area (steering wheel, chart table, radar) + engine area (boiler, pressure valves, electrical panel, pipes running along every wall) | Noisy, crowded, bursts of steam block vision at times | Emergency meeting location; hide behind machinery; noise masks sounds |
| Cargo hold | Shelves and crates stacked like a maze, coal store, ammo store, bilge pump | Dark, narrow, quiet | Easiest place to eliminate someone; bodies can be hidden in crates |

The bridge & engine room is designed large and freely laid out, with room for both the meeting table and the machinery.

### Connections
- Deck ↔ Bridge: 2 steel doors on either side + an outer staircase to the bridge roof.
- Deck ↔ Cargo hold: a large cargo hatch in the middle of the deck (the crane lowers cargo through it) + 1 ladder at the bow.
- Bridge ↔ Cargo hold: 1 narrow pipe corridor, single file only.
- Maintenance ducts: **saboteurs only**, connecting all 3 spaces.

### Lighting and security cameras
- The deck follows the weather (day, night, fog); inside the ship uses electric lights. During a power cut only flashlights remain.
- Security cameras at the cargo hatch, the pipe corridor and both deck doors; viewed from the radar desk.

---

## 3. Roles

The server assigns roles secretly at the start. **A client only knows its own role.** Saboteurs know their teammates.

| Role | Team | Abilities | Default |
| --- | --- | --- | --- |
| Sailor | Ship | Do tasks, fix sabotages, report bodies, call meetings, vote | On |
| Saboteur | Saboteurs | Eliminate, sabotage, use maintenance ducts, fake tasks | On |
| Chief Engineer | Ship | Fixes sabotages twice as fast; once per match can fix a sabotage remotely | Off |
| Ship's Doctor | Ship | Views the health log: who has been eliminated and how long ago | Off |
| Navigator | Ship | Views security cameras from anywhere for 10 seconds, 45-second cooldown | Off |
| Deserter | Solo | Wins if the crew votes them overboard | Off |

**Ghosts:** eliminated players become ghosts, pass through walls and can only talk to other ghosts. Sailor ghosts can still do tasks; saboteur ghosts can still trigger minor sabotages.

---

## 4. Win conditions

The match ends as soon as one side meets any of its conditions. **The server checks after every relevant event** (task completed, elimination, vote, sabotage timer expiring).

- **Sailors win:** the voyage bar reaches 100%, OR all saboteurs have been thrown overboard.
- **Saboteurs win:** living saboteurs ≥ living sailors, OR a critical sabotage timer runs out without being fixed.
- **Deserter** (if enabled): wins alone when voted overboard; both other teams lose.

---

## 5. Match flow

1. **Lobby:** the host creates a room, shares a 6-character invite code, adjusts settings, starts when enough players have joined.
2. **Secret role reveal:** the role is shown on screen for a few seconds.
3. **Voyage:** tasks, sabotages, eliminations.
4. **Emergency meeting:** triggered by a body report or the alarm bell.
5. **Vote and throw overboard.**
6. The server checks win conditions. If no side has won, return to step 3. Typically 3–5 rounds per match.
7. **End of match:** announce the winning side and everyone's roles, return to the lobby.

During the voyage the match can end immediately if the voyage bar fills or a critical sabotage timer expires.

---

## 6. Sailor tasks

Each sailor gets 5–6 tasks spread across the 3 spaces, **with at least 1 task spanning 2 spaces**. Every completed task advances the shared voyage bar.

| ID | Task | Space | Type | How (mini-game) |
| --- | --- | --- | --- | --- |
| T01 | Spot mines | Deck | Short | Climb the crow's nest, tap the bright spots on the sea |
| T02 | Secure deck cargo | Deck | Short | Tighten 3 ropes |
| T03 | Inspect the lifeboat | Deck | Short | Open the cover, count life jackets, close it |
| T04 | Shovel coal into the furnace | Bridge & engine room | Short | Tap repeatedly 5 times |
| T05 | Balance the pressure | Bridge & engine room | Short | Turn the valve until the needle is in the green zone |
| T06 | Repair the electrical panel | Bridge & engine room | Short | Connect wires by color |
| T07 | Hold the course | Bridge & engine room | Long | Keep the compass needle in the green zone for 10 seconds |
| T08 | Inventory check | Cargo hold | Short | Scan the codes of 3 assigned crates |
| T09 | Pump the bilge | Cargo hold | Long | Hold the pump button for 8 seconds |
| T10 | Load the cannon | Cargo hold → Deck | Multi-step | Take a shell from the ammo store and carry it to a turret; move slowly while carrying |
| T11 | Haul coal | Cargo hold → Bridge & engine room | Multi-step | Push a coal cart through the pipe corridor to the furnace |
| T12 | Move cargo with the crane | Deck + Cargo hold | 2 players | 1 player hooks a crate in the hold, 1 player operates the crane on deck |
| T13 | Log the route | Deck → Bridge & engine room | Multi-step | Take a star reading at the crow's nest, enter it at the chart table |

### Task rules
- **Visual tasks:** T10 (turret rotates), T12 (crane lifts a crate), T04 (smokestack puffs steam). Anyone seen completing one of these is confirmed as a sailor.
- Saboteurs receive a fake task list; they **cannot** advance the voyage bar and **cannot** trigger visual effects.
- Task mini-game screens **must not cover the whole screen**, so players can still see someone approaching.
- **The server validates** every task completion: correct assignee, correct position, minimum duration met.

---

## 7. Sabotages

The saboteur team shares a 30-second cooldown. At most 1 critical sabotage can be active at a time.

| ID | Sabotage | Space | Severity | Effect | Fix |
| --- | --- | --- | --- | --- | --- |
| S01 | Boiler explosion | Bridge & engine room | Critical | 45-second countdown; when it ends, saboteurs win | 2 players hold 2 valves at opposite ends of the engine area |
| S02 | Hold flooding | Cargo hold | Critical | 60-second countdown; players in the hold move slowly | Weld 2 leaks + pump the water out |
| S03 | Power cut | Whole interior | Medium | Bridge and cargo hold go dark, cameras off | Reset 5 breakers at the electrical panel |
| S04 | Fog | Deck | Medium | Other players' names hidden on deck | Turn on the searchlight at the crow's nest and sound the ship's horn |
| S05 | Heavy seas | Deck | Medium | Players on deck slip; unsecured cargo falls and blocks paths | Hold the steering wheel to change course |
| S06 | Jammed cargo hatch | Deck + Cargo hold | Minor | Traps players in the hold for 10 seconds; only the pipe corridor leads out | Opens automatically when the timer ends |
| S07 | Collapsed shelf | Cargo hold | Minor | Blocks 1 path in the maze | 2 players clear it together |
| S08 | Radio jamming | Bridge & engine room | Minor | Task list disappears from the screen | Retune the frequency at the radar desk |

---

## 8. Eliminations and bodies

- Must stand next to the target; cooldown 25–35 seconds (host setting, default 30).
- No eliminations in the first 15 seconds of the match or the 15 seconds after each meeting.
- A short ~1-second animation during which the saboteur stands still and can be seen by passers-by.
- **Body handling by space:**
  - Deck: push the body overboard. No body is left, but it takes 3 seconds at the rail and is very visible.
  - Cargo hold: stuff the body into a crate. Whoever opens that crate during an inventory check discovers it.
  - Bridge & engine room: the body stays in place; it can only be dragged slowly behind machinery.
- Anyone who sees a body presses **Report** to open a meeting immediately. A player who vanished without a trace is only discovered at the next meeting or by the Ship's Doctor.

---

## 9. Emergency meetings and voting

1. **Open a meeting:** report a body, or ring the bell on the bridge (once per player per match). The bell cannot be rung during a critical sabotage.
2. **Summary** (5 seconds): who called the meeting, where the body was found, who has been eliminated.
3. **Discussion** (default 60 seconds): voice open to all living players regardless of distance; text chat and a "point at player" button.
4. **Voting** (default 30 seconds): pick 1 name or **Skip**; votes are anonymous until revealed.
5. **Result:** the player with the most votes is thrown overboard. On a tie or if Skip wins, nobody is thrown.
6. **Role reveal** of the ejected player: host setting.

After a meeting, everyone respawns on the bridge; all active sabotages stop.

---

## 10. Vision, camera and voice

- **Third-person camera** does not clip through walls (raycast); in tight spaces it pulls in over the shoulder.
- **Vision cone:** other players are only clearly visible in the lit area in front; behind you, only faint shadows and footsteps.
- **Server-side visibility filtering (mandatory):** the server only sends the positions of players a client can actually see.
- Saboteurs see slightly better in the dark than sailors, especially during a power cut.
- **Proximity voice:** outside meetings, players only hear others within ~10 m, muffled by walls. Saboteurs have a private channel. Ghosts only hear and talk to ghosts.
- **Sound as a clue:** maintenance ducts clank, eliminations make an impact sound, audible within a few meters.

---

## 11. Mobile controls

| Screen area | Action |
| --- | --- |
| Left half | Floating joystick: push lightly to walk, fully to run |
| Right half | Swipe to rotate the camera |
| Large bottom-right button | Context action: Do task, Fix, Report, Climb |
| Red button (saboteurs only) | Eliminate, use ducts, open sabotage menu |
| Top left | Task list and voyage bar |
| Top right | Map of the 3 spaces, tap to view each area |
| Microphone icon | Hold to talk or toggle open mic |

Saboteurs have the exact same Action button as sailors, so someone sitting next to them can't guess their role. Desktop: WASD + mouse + E/Q keys.

---

## 12. Room settings

| Setting | Default | Range |
| --- | --- | --- |
| Number of saboteurs | 1 (6–7 players), 2 (8–10 players) | 1–3 |
| Elimination cooldown | 30 seconds | 20–45 seconds |
| Discussion time | 60 seconds | 30–120 seconds |
| Voting time | 30 seconds | 15–60 seconds |
| Tasks per player | 5 | 3–8 |
| Alarm bells per player | 1 | 0–3 |
| Reveal role on ejection | On | On / Off |
| Special roles | Off | Toggle each role |
| Voice radius | 10 m | 5–20 m |
| Room type | 6-character invite code | Invite code / Public |

---

## 13. Non-functional requirements

### Performance (client)
- Target **stable 30 FPS on mid-range phones**, 60 FPS on better devices.
- Initial download ≤ 15 MB; reach the lobby in ≤ 10 seconds on 4G.
- Per-frame budget: ≤ 150 draw calls, ≤ 150k on-screen triangles; at most 1 shadow-casting light.

### Networking
- The server is authoritative for everything.
- Server tick rate: 20 Hz.
- Clients send **input**, not positions.
- Clients predict their own movement (client prediction) and smooth other players (interpolation, ~100 ms delay).
- Character positions are in **ship-local coordinates**.
- Playable at latencies up to 150 ms.

### Security and anti-cheat
- Never send other players' roles to a client.
- Server-side visibility filtering.
- The server validates distance for eliminations, tasks and sabotage fixes.
- Never trust any state coming from the client.

### Compatibility
- Latest 2 versions of Chrome Android and Safari iOS.
- iOS: enable audio and microphone after the first tap (an "Enter game" button); no vibration on Safari iOS.

---

## 14. Technology (all free)

| Layer | Technology |
| --- | --- |
| Client | TypeScript, Vite, Three.js, nipplejs, nakama-js, livekit-client (Rapier optional later, visual-only physics) |
| Game server | Nakama (Apache 2.0), match logic written with the Go runtime |
| Database | PostgreSQL |
| Voice | Self-hosted LiveKit server |
| Infrastructure | Docker Compose. Playtests: a home machine in Vietnam exposed via Cloudflare Tunnel. Production: Oracle Cloud Always Free, Singapore region (no Vietnam region exists). Client hosted on Cloudflare Pages or GitHub Pages |
| Art | Blender, Kenney, Quaternius, Mixamo; GLB format; prefer CC0 assets |
| Audio | Freesound, Kenney Audio, Audacity |

---

## 15. First prototype scope (MVP)

The single goal: **do 6 players want to keep playing after 3 matches in a row?** Graphics use blockout boxes.

### In the MVP
- [ ] Invite-code rooms, 6 online players, 1 saboteur
- [ ] Smooth third-person movement on a blockout ship with 3 spaces
- [ ] 4 tasks: T01 spot mines, T04 shovel coal, T08 inventory check, T10 load the cannon
- [ ] 2 sabotages: S03 power cut, S01 boiler explosion
- [ ] Eliminate, report, meeting, vote, throw overboard
- [ ] Limited vision filtered by the server
- [ ] Runs on Chrome Android and Safari iOS

### Not in the MVP
Proximity voice (use Discord during playtests), special roles, maintenance ducts, deck weather, room settings, final art.

### MVP rule decisions (2026-12-02)
These fill gaps in the rules above for the MVP only.

| # | Topic | Decision |
| --- | --- | --- |
| R1 | Task assignment | Every sailor gets all 4 MVP tasks (T01, T04, T08, T10); T10 is the cross-space task. |
| R2 | Voyage bar | Completed sailor tasks / total sailor tasks. Sailor ghosts keep doing tasks. |
| R3 | Ghosts | Move through walls, invisible to the living, can do tasks, no chat. |
| R4 | Bodies | Stay where they fell in every space. Push overboard, crate and drag are post-MVP. |
| R5 | Vision filter | Visible if: same space AND line of sight not blocked by walls AND (inside a 120° front cone within 18 m on deck / 10 m inside, OR within a 2.5 m 360° proximity bubble). |
| R6 | Power cut (S03) | Interior vision radius: sailors 3.5 m, saboteurs 7 m. Deck unaffected. |
| R7 | Sabotage cooldown | No sabotage in the first 15 s of the match or after a meeting; then shared 30 s cooldown; none during meetings. |
| R8 | Fake tasks | Saboteurs can open task mini-games; the server ignores progress and triggers no visual effect. |
| R9 | Meetings | No in-game voice or text chat (Discord). Voting UI only. Role reveal on ejection: On. |
| R10 | Disconnects | 30 s reconnect window keeps the slot; after that the player counts as eliminated with no body. |
| R11 | Dev mode | Can start with 2+ players and force roles. Production requires 6. |
| R12 | Fixed config | 1 saboteur, kill cooldown 30 s, discussion 60 s, voting 30 s, 1 bell per player. |

### Movement and collision (MVP)
Character movement uses a simple shared 2D collision function (axis-aligned wall boxes per deck level, stairs/ladders/hatches as transition zones) over a shared ship layout JSON. It is implemented in Go (server) and TypeScript (client) with a parity test. No physics engine runs on the server.

---

## 16. Open questions
- [x] Official game name → **Steel Mutiny** (Vietnamese: *Nổi Loạn Tàu Thép*)
- [x] Do players need accounts? → **No**: display name + room code
- [x] Server hosting for Vietnam → **Playtests on a home machine in Vietnam (Cloudflare Tunnel); production on Oracle Always Free Singapore**
- [x] Publish to app stores after the MVP? → **No**, web/PWA only
