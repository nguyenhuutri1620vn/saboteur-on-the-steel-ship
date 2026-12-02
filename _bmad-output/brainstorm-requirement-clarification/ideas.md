---
topic: Clarify open questions in RAW_REQUIREMENT for Saboteur on the Steel Ship
goal: Lock enough decisions to start building the MVP without guessing
mode: partner
created: 2026-12-02T23:24
status: complete
---

- (decision by user) No accounts: players join with just a display name + room code
- (decision by user) Host the server in Vietnam first (lowest latency for VN players)
- (decision by user) Do not publish to app stores after the MVP; stay web/PWA
- (direction by user) Wants game name suggestions in both English and Vietnamese
- (direction by user) Session is loose (no initiative); stance Creative Partner implied by asking for suggestions
- (technique) started Word Mash-up naming (EN/VI pairs)
- (idea by coach) Steel Mutiny / Nổi Loạn Tàu Thép
- (idea by coach) Who Sinks the Ship? / Ai Đánh Chìm Tàu?
- (idea by coach) Rivets & Lies / Đinh Tán & Dối Trá
- (idea by coach) Iron Tide / Sóng Sắt
- (idea by coach) Full Steam Traitor / Nội Gián Hơi Nước
- (idea by coach) Smokestack Secrets / Bí Mật Ống Khói
- (idea by coach) Hull Breach / Thủng Thân Tàu
- (decision by user) Official name: Steel Mutiny (VI: Nổi Loạn Tàu Thép); quick web search found no existing game with that exact title
- (insight by coach) Oracle Always Free has no Vietnam region; nearest is Singapore. A free VN server means self-hosting (home machine/mini PC) or a paid VN VPS
- (insight by coach) Rapier has no Go port: server cannot run Rapier, so character movement must be a simple shared 2D collision function (AABB/segment walls from a shared layout JSON) written in Go+TS with a parity test
- (technique) started Rule-gap sweep: coach proposes defaults for MVP ambiguities, user accepts/changes by number
- (idea by coach) R1 Tasks: each sailor gets all 4 MVP tasks (T01,T04,T08,T10); T10 is the cross-space task
- (idea by coach) R2 Voyage bar = completed sailor tasks / total sailor tasks; ghost sailors keep doing tasks
- (idea by coach) R3 Ghosts in MVP: free movement through walls, invisible to living, can do tasks, no chat
- (idea by coach) R4 Bodies in MVP stay where they fell in every space; push-overboard/crate/drag deferred
- (idea by coach) R5 Vision: same space + LOS raycast vs walls + 120deg cone (deck 18m, interior 10m) + 2.5m 360deg proximity bubble
- (idea by coach) R6 Power cut: interior vision sailors 3.5m, saboteur 7m; deck unaffected
- (idea by coach) R7 Sabotage cooldown starts at 15s grace like kills; shared 30s; no sabotage while meeting
- (idea by coach) R8 Saboteur fake tasks: can open mini-game, server ignores progress, no visual effect
- (idea by coach) R9 Meeting in MVP: no in-game voice/text; discussion via Discord; vote UI only; role reveal on ejection On
- (idea by coach) R10 Disconnect: 30s reconnect window keeps slot; after that treated as eliminated with no body
- (idea by coach) R11 Dev mode allows starting with 2+ players and forcing role; production requires 6
- (idea by coach) R12 Fixed MVP config: 1 saboteur, kill cd 30s, discuss 60s, vote 30s, 1 bell/player
- (idea by coach) M0 Scaffold: Vite+TS client, Go module, docker compose nakama+postgres, pluginbuilder, check scripts
- (idea by coach) M1 Lobby: name entry, device auth, create/join by 6-char code, host start
- (idea by coach) M2 Blockout ship + local movement: 3 spaces, joystick, swipe camera, 3rd-person camera raycast
- (idea by coach) M3 Netcode: shared movement Go/TS + parity test, 20Hz tick, prediction/reconcile, interpolation
- (idea by coach) M4 Roles + server visibility filtering
- (idea by coach) M5 4 tasks + voyage bar + sailor win
- (idea by coach) M6 Kill/report/bell/meeting/vote/eject + all win conditions
- (idea by coach) M7 Sabotages S03 power cut, S01 boiler
- (idea by coach) M8 Mobile polish (iOS), deploy, 6-player playtest
- (decision by user) Hosting: playtest on a home machine in VN via Cloudflare Tunnel; production on Oracle Always Free Singapore
- (decision by user) Accept rule defaults R1-R12 as written
- (decision by user) Drop Rapier for MVP: shared 2D collision movement function (Go+TS, parity test) over a shared ship layout JSON
- (decision by user) Accept milestone breakdown M0-M8; write the M0 plan next
- (insight) Outcome: all 4 open questions closed, 12 MVP rule gaps defaulted, Rapier replaced by shared 2D movement (keeps prediction parity achievable), hosting split playtest-VN-home / prod-Oracle-Singapore; next is M0 scaffold plan
