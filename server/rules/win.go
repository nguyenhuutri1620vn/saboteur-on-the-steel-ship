package rules

// Winners and reasons sent in GAME_OVER.
const (
	WinnerSailors   = "sailors"
	WinnerSaboteurs = "saboteurs"

	ReasonVoyage = "voyage" // the voyage bar reached 100%
)

// GameOver is the end-of-match verdict.
type GameOver struct {
	Winner string
	Reason string
}

// WinState is what win conditions look at. M6 adds living counts and votes, M7 sabotage timers.
type WinState struct {
	VoyagePercent int
}

// CheckWin returns the verdict if a side has won (RAW_REQUIREMENT §4). The server calls it
// after every relevant event.
func CheckWin(w WinState) (GameOver, bool) {
	if w.VoyagePercent >= 100 {
		return GameOver{Winner: WinnerSailors, Reason: ReasonVoyage}, true
	}
	return GameOver{}, false
}
