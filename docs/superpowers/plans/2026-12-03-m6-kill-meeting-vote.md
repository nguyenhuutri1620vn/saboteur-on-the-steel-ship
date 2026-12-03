# M6 Eliminate, Report, Bell, Meeting, Vote, Eject Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** The saboteur can eliminate a sailor next to them (cooldown 30 s, not in the first 15 s or the 15 s after a meeting). The victim becomes a ghost and a body stays where they fell (R4). Anyone alive who sees a body can Report; anyone alive can ring the bell on the bridge once per match. A meeting freezes the game: summary 5 s → voting 30 s (R9: no chat; discussion happens on Discord, so the 60 s discussion runs with the vote buttons already visible) → result → ejection with role reveal (R9). Everyone respawns at the bridge. Win conditions: all saboteurs ejected → sailors; living saboteurs ≥ living sailors → saboteurs; checked after every elimination, vote and disconnect.

**Spec:** RAW_REQUIREMENT §3 (ghosts), §4, §8, §9, §11 (red button), §15 R2, R3, R4, R9, R10, R12.

## Decisions taken without the owner (review these)

| # | Question | Decision |
| --- | --- | --- |
| D1 | Kill range | 1.5 m, same level, line of sight (same LOS function as visibility). Server checks. |
| D2 | Kill cooldown timing | 30 s from the previous kill; also blocked for 15 s after match start and after each meeting ends (§8). Stored as "next allowed tick". |
| D3 | Kill animation (§8 "~1 s, saboteur stands still") | Server freezes the killer's input for 1 s (inputs ignored, acked). Victim's body appears instantly. |
| D4 | Bodies | `bodies` list `{slot, x, z, level}` sent in a new `STATE_BODIES` (op 103) **filtered by visibility like players** (a body is visible if a player at that point would be). Sent on change and to newly-seeing viewers via the snapshot path: bodies are appended to each snapshot as a second section. |
| D5 | Ghosts (R3) | Ghosts keep moving (no wall collision is post-MVP; MVP ghosts collide like the living to keep one movement function), are **invisible to the living** (never in a living player's snapshot), see everyone, can do tasks (sailor ghosts still fill the bar, R2), cannot report, ring, vote, or be voted. Ghosts see other ghosts. |
| D6 | Report range | 3 m from the body, same level, body visible to the reporter. |
| D7 | Bell | Station `bell` on the bridge (layout), 1 use per living player per match (R12), not during a critical sabotage (M7). |
| D8 | Meeting phases | `summary` 5 s → `voting` 60 + 30 s merged into one 90 s phase with a visible timer (R9: talk on Discord, vote any time) → `result` 5 s. Voting ends early when every living player has voted. |
| D9 | Vote counting | Most votes is ejected; a tie, or Skip ≥ the top count, ejects nobody. Votes are hidden until the result; the result shows counts per player and who voted for whom is **not** shown (anonymous, §9). |
| D10 | Ejection reveal (R9 On) | Result shows "Bob was thrown overboard. Bob was a sailor." |
| D11 | After a meeting | Everyone (alive and ghosts) teleports to the bridge spawn ring; bodies are cleared; active sabotages stop (M7); kill cooldown restarts (15 s grace). |
| D12 | Red button | Saboteurs only, bottom-right above the Action button: "Eliminate" enabled when a living sailor is in range. Sailors never get this element (identical HUD otherwise). |
| D13 | Report | The Action button becomes "Report" near a visible body (priority over tasks). The bell station shows "Ring bell". |
| D14 | Disconnect (R10) | 30 s grace keeps the slot; after that the player is eliminated with no body. Win check runs. |

## Protocol additions

| Op | Name | Dir | Payload |
| --- | --- | --- | --- |
| 20 | KILL_REQUEST | C→S | `{"target":slot}` |
| 30 | MEETING_REPORT | C→S | `{"body":slot}` |
| 31 | MEETING_BELL | C→S | `{}` |
| 40 | VOTE_CAST | C→S | `{"target":slot}` or `{"target":-1}` (skip) |
| 104 | STATE_ALIVE | S→all | `{"dead":[slot…]}` (who is dead; public once a meeting summary shows it) — sent only at meeting start; your own death is sent to you at once in `KILL_YOU`. |
| 120 | KILL_YOU | S→victim | `{}` |
| 130 | MEETING_STATE | S→all | `{"phase","endsInMs","caller","reason":"body"\|"bell","dead":[slot…],"voted":[slot…],"result"?:{"ejected":slot\|-1,"role"?,"counts":{slot:n},"skip":n}}` |
| 131 | MEETING_END | S→all | `{}` |

Snapshot entry gains a flag field: `[slot, x_mm, z_mm, level, heading_crad, flags]` (bit 0 = ghost, bit 1 = body). Bodies use the victim's slot with the body flag; the ghost of that slot is a separate entry flagged ghost (only to ghosts).

## Tasks

1. `server/rules/kill.go`, `meeting.go`, `win.go` (eliminations: cooldown/grace/range; meeting state machine; vote tally; parity-win) + tests. Commit.
2. Handler: kill, report, bell, meeting phases with timers, respawn, ghost visibility, bodies in snapshot, win checks, disconnect grace; tests incl. "a sailor never learns who the saboteur is from a kill" (only the victim gets KILL_YOU; others see a body only if they can see it). Commit.
3. Client: protocol mirror, snapshot flags, bodies rendering, ghost rendering (translucent, only for ghosts), red Eliminate button, Report/Bell on the Action button, meeting overlay (summary, vote grid, timer, result). E2E. Commit.
