package rules

// Winners and reasons sent in GAME_OVER.
const (
	WinnerSailors   = "sailors"
	WinnerSaboteurs = "saboteurs"

	ReasonVoyage  = "voyage"  // the voyage bar reached 100%
	ReasonEjected = "ejected" // every saboteur was thrown overboard (or left)
	ReasonParity  = "parity"  // living saboteurs >= living sailors
	ReasonBoiler  = "boiler"  // the boiler sabotage countdown ran out
)

// GameOver is the end-of-match verdict.
type GameOver struct {
	Winner string
	Reason string
}

// WinState is what win conditions look at.
type WinState struct {
	VoyagePercent   int
	LivingSailors   int
	LivingSaboteurs int
	// CheckCrew enables the head-count conditions. The handler sets it after a change in
	// who is alive (elimination, ejection, leave). Head counts only change through those
	// events, so this matches §4 while letting 2-player dev rooms (1 vs 1) play.
	CheckCrew bool
	// BoilerExploded: the critical sabotage timer ran out (§4).
	BoilerExploded bool
}

// CheckWin returns the verdict if a side has won (RAW_REQUIREMENT §4). The server calls it
// after every relevant event.
func CheckWin(w WinState) (GameOver, bool) {
	if w.BoilerExploded {
		return GameOver{Winner: WinnerSaboteurs, Reason: ReasonBoiler}, true
	}
	if w.VoyagePercent >= 100 {
		return GameOver{Winner: WinnerSailors, Reason: ReasonVoyage}, true
	}
	if !w.CheckCrew {
		return GameOver{}, false
	}
	if w.LivingSaboteurs == 0 {
		return GameOver{Winner: WinnerSailors, Reason: ReasonEjected}, true
	}
	if w.LivingSaboteurs >= w.LivingSailors {
		return GameOver{Winner: WinnerSaboteurs, Reason: ReasonParity}, true
	}
	return GameOver{}, false
}
