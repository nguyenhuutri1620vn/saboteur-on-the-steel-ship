# Steel Mutiny (Nổi Loạn Tàu Thép)

A 3D third-person social deduction game for mobile browsers. Rules: `docs/RAW_REQUIREMENT_1.md`.

## Quick start

1. `cd infra && docker compose up --build -d` (Nakama + Postgres with the Go plugin)
2. `cd client && npx npm@11 install && npm run dev -- --host`
3. Open http://localhost:5180 (or http://<mac-lan-ip>:5180 from a phone on the same Wi-Fi) and tap **Enter game**; you should see "Connected".

See `CLAUDE.md` for checks and project rules.
