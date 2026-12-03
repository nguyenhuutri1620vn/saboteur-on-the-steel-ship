# M7 Sabotages S03 (power cut) + S01 (boiler) — as implemented

## Decisions taken without the owner (review these)

| # | Decision |
| --- | --- |
| D1 | Saboteurs trigger sabotages from anywhere via a red "Sabotage" button + menu (saboteurs only). Ghost saboteurs cannot (no minor sabotage in the MVP). |
| D2 | S03 fix: 5 breaker switches at station `breakers` in the cargo hold (-16.8, -5.5); server checks distance only (no minimum time). |
| D3 | S01 fix: valves `valve-a` (-24.5, -3.0) and `valve-b` (-14.0, 3.4) on the bridge. Tap "Hold valve" to hold (toggle, mobile friendly); walking away or dying lets go. Both held by 2 different living players for 1 s fixes it. 45 s countdown, then saboteurs win (`boiler`). |
| D4 | Power cut vision (R6): server interior range 3.5 m sailors / 7 m saboteurs (bubble and cone unchanged); client darkens interior with fog. |
| D5 | A meeting stops all sabotages; 15 s grace after match start and each meeting; shared 30 s cooldown; bell blocked during the boiler. |

Protocol: SABOTAGE_START 50 `{"kind"}`, SABOTAGE_FIX 51 `{"station"}`, SABOTAGE_HOLD 52 `{"station","hold"}`, STATE_SABOTAGE 103 `{"powerCut","boiler":null|{"endsInMs","held"}}`.
