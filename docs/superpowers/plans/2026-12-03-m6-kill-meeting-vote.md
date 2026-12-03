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

## Protocol additions (as implemented)

| Op | Name | Dir | Payload |
| --- | --- | --- | --- |
| 20 | KILL_REQUEST | C→S | `{"target":slot}` |
| 30 | MEETING_REPORT | C→S | `{"body":slot}` |
| 31 | MEETING_BELL | C→S | `{}` |
| 40 | VOTE_CAST | C→S | `{"target":slot}` or `{"target":-1}` (skip) |
| 120 | KILL_YOU | S→victim only | `{}` |
| 130 | MEETING_STATE | S→all | `{"phase":"summary"\|"voting"\|"result"\|"ended","endsInMs","caller","reason":"body"\|"bell","body","dead":[slot…],"voted":[slot…],"result"?:{"ejected","role"?,"counts":[{slot,votes}],"skip"}}` |

Snapshot entries gain a 6th field, `flags` (1 = ghost, only ever sent to ghosts; 2 = body). Bodies use the victim's slot.

## Changes made while implementing (review these)

| # | Change |
| --- | --- |
| C1 | D3 freeze counts the killer's next 20 **inputs** (not ticks) on both sides, applied as speed scale 0, so client prediction stays exact. The client starts the freeze when it presses Eliminate. Meetings also use scale 0. |
| C2 | Head-count win conditions (parity, all saboteurs gone) are checked only after a change in who is alive (elimination, ejection, leave). In production this is identical to §4; it lets 2-player dev rooms (1 vs 1) play tasks without an instant saboteur win. |
| C3 | D14 simplified: leaving mid-game counts as eliminated with no body immediately; the 30 s reconnect window (R10) moves to M8. |
| C4 | The bell is a station `bell` on the bridge at (-14.5, -3.9). |
| C5 | Ghosts still collide with walls (one movement function); walking through walls (R3) is post-MVP. |
| C6 | The ejected player's death is applied at the result; the win check runs when the result phase ends, so everyone sees the ejection first. |

## Tasks

1. `server/rules/kill.go`, `meeting.go`, `win.go` (eliminations: cooldown/grace/range; meeting state machine; vote tally; parity-win) + tests. Commit.
2. Handler: kill, report, bell, meeting phases with timers, respawn, ghost visibility, bodies in snapshot, win checks, disconnect grace; tests incl. "a sailor never learns who the saboteur is from a kill" (only the victim gets KILL_YOU; others see a body only if they can see it). Commit.
3. Client: protocol mirror, snapshot flags, bodies rendering, ghost rendering (translucent, only for ghosts), red Eliminate button, Report/Bell on the Action button, meeting overlay (summary, vote grid, timer, result). E2E. Commit.
