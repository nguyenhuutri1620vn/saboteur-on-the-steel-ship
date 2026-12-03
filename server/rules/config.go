// Package rules holds the game rules as pure functions: they take state plus an event
// and return the new state, with no dependency on Nakama, so they are easy to unit test.
package rules

// Room limits and lobby constants (RAW_REQUIREMENT §1, §12, §15 R11).
const (
	MaxPlayers     = 10
	MinPlayersProd = 6
	// MinPlayersDev lets a room start with 2 players when dev mode is on (R11).
	MinPlayersDev = 2

	InviteCodeLength = 6
	// InviteAlphabet leaves out I, O, 0 and 1 so codes are easy to read aloud.
	InviteAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

	MaxNameRunes = 16
)

// MinPlayersFor returns how many players a room needs before the host can start.
func MinPlayersFor(devMode bool) int {
	if devMode {
		return MinPlayersDev
	}
	return MinPlayersProd
}
