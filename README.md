# Steel Mutiny (Nổi Loạn Tàu Thép)

A 3D third-person social deduction game for mobile browsers. Rules: `docs/RAW_REQUIREMENT_1.md`.

## Quick start

1. `cd infra && docker compose up --build -d` (Nakama + Postgres with the Go plugin)
2. `cd client && npx npm@11 install && npm run dev -- --host`
3. Open http://localhost:5180 (or http://<mac-lan-ip>:5180 from a phone on the same Wi-Fi) and tap **Enter game**, type a name and **Create room**. Share the 6-character code; others tap **Join**. The host presses **Start** (2 players are enough in dev mode, 6 in production).
4. To test alone, open a second tab with `?player=2` (dev builds give each `?player=N` tab its own account).

See `CLAUDE.md` for checks and project rules.
