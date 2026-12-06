package rules

import (
	"errors"
	"sort"
	"strconv"
	"strings"
)

// Phase is the room's lifecycle stage.
type Phase string

const (
	PhaseLobby   Phase = "lobby"
	PhaseStarted Phase = "started"
)

// Lobby errors. The match handler maps them to GAME_ERROR codes.
var (
	ErrRoomFull         = errors.New("room is full")
	ErrAlreadyStarted   = errors.New("game already started")
	ErrNotHost          = errors.New("only the host can start")
	ErrNotEnoughPlayers = errors.New("not enough players")
)

// LobbyPlayer is one member of a room.
type LobbyPlayer struct {
	UserID    string
	SessionID string
	Name      string
	JoinOrder int
}

// Lobby is the pre-game room state.
type Lobby struct {
	Code       string
	Phase      Phase
	HostID     string
	MinPlayers int
	Players    []LobbyPlayer
	NextOrder  int
}

// NewLobby returns an empty room in the lobby phase.
func NewLobby(code string, minPlayers int) Lobby {
	return Lobby{Code: code, Phase: PhaseLobby, MinPlayers: minPlayers}
}

func (l Lobby) indexOf(userID string) int {
	for i, p := range l.Players {
		if p.UserID == userID {
			return i
		}
	}
	return -1
}

func (l Lobby) withPlayers(players []LobbyPlayer) Lobby {
	l.Players = players
	return l
}

func (l Lobby) copyPlayers() []LobbyPlayer {
	return append([]LobbyPlayer(nil), l.Players...)
}

// CanJoin reports whether userID may join now. A current member may always rejoin.
func CanJoin(l Lobby, userID string) error {
	if l.indexOf(userID) >= 0 {
		return nil
	}
	if l.Phase != PhaseLobby {
		return ErrAlreadyStarted
	}
	if len(l.Players) >= MaxPlayers {
		return ErrRoomFull
	}
	return nil
}

// Join adds a player, or, if userID is already a member, moves them to the new session
// and returns the replaced session id (name and join order are kept).
func Join(l Lobby, userID, sessionID, rawName string) (Lobby, string, error) {
	if i := l.indexOf(userID); i >= 0 {
		players := l.copyPlayers()
		old := players[i].SessionID
		players[i].SessionID = sessionID
		return l.withPlayers(players), old, nil
	}
	if err := CanJoin(l, userID); err != nil {
		return l, "", err
	}
	name, err := SanitizeName(rawName)
	if err != nil {
		return l, "", err
	}
	next := l.withPlayers(append(l.copyPlayers(), LobbyPlayer{
		UserID: userID, SessionID: sessionID, Name: uniqueName(l.Players, name), JoinOrder: l.NextOrder,
	}))
	next.NextOrder++
	if next.HostID == "" {
		next.HostID = userID
	}
	return next, "", nil
}

func uniqueName(players []LobbyPlayer, name string) string {
	taken := func(n string) bool {
		for _, p := range players {
			if strings.EqualFold(p.Name, n) {
				return true
			}
		}
		return false
	}
	if !taken(name) {
		return name
	}
	for k := 2; ; k++ {
		suffix := " " + strconv.Itoa(k)
		candidate := truncateRunes(name, MaxNameRunes-len(suffix)) + suffix
		if !taken(candidate) {
			return candidate
		}
	}
}

// Leave removes the player only if sessionID is their current session, so a stale
// session closing after a rejoin does not kick them. The earliest joiner becomes host.
func Leave(l Lobby, userID, sessionID string) (Lobby, bool) {
	i := l.indexOf(userID)
	if i < 0 || l.Players[i].SessionID != sessionID {
		return l, false
	}
	players := append(l.copyPlayers()[:i], l.Players[i+1:]...)
	next := l.withPlayers(players)
	if next.HostID == userID {
		next.HostID = ""
		best := -1
		for _, p := range players {
			if best < 0 || p.JoinOrder < best {
				best = p.JoinOrder
				next.HostID = p.UserID
			}
		}
	}
	return next, true
}

// ReturnToLobby reopens the room after a match ends so the host can start another.
func ReturnToLobby(l Lobby) Lobby {
	l.Phase = PhaseLobby
	return l
}

// Start moves the room to the started phase if the host asks and enough players are in.
func Start(l Lobby, userID string) (Lobby, error) {
	switch {
	case l.Phase != PhaseLobby:
		return l, ErrAlreadyStarted
	case userID != l.HostID:
		return l, ErrNotHost
	case len(l.Players) < l.MinPlayers:
		return l, ErrNotEnoughPlayers
	}
	l.Phase = PhaseStarted
	return l, nil
}

// ReconnectTicks is how long a player who drops mid-match keeps their slot (R10: 30 s).
const ReconnectTicks = 30 * 20

// Disconnect marks a player's session as gone mid-match while keeping their slot, so
// they can rejoin (R10). Only their current session counts, like Leave.
func Disconnect(l Lobby, userID, sessionID string) (Lobby, bool) {
	i := l.indexOf(userID)
	if i < 0 || sessionID == "" || l.Players[i].SessionID != sessionID {
		return l, false
	}
	players := l.copyPlayers()
	players[i].SessionID = ""
	return l.withPlayers(players), true
}

// DropDisconnected removes every player without a session (used when the room
// returns to the lobby, and when a reconnect window expires).
func DropDisconnected(l Lobby) Lobby {
	for _, p := range l.Players {
		if p.SessionID == "" {
			l, _ = Leave(l, p.UserID, "")
		}
	}
	return l
}

// ExpiredDisconnects returns, sorted, the players whose reconnect deadline (a sim
// tick) is at or before tick.
func ExpiredDisconnects(deadlines map[string]int64, tick int64) []string {
	var out []string
	for id, until := range deadlines {
		if tick >= until {
			out = append(out, id)
		}
	}
	sort.Strings(out)
	return out
}
