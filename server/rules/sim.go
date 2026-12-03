package rules

import (
	"errors"

	"steelmutiny/server/movement"
)

// Input validation errors (the match handler logs and drops these).
var (
	ErrUnknownPlayer = errors.New("unknown player")
	ErrStaleInput    = errors.New("stale or repeated input sequence")
	ErrBadInput      = errors.New("input out of range")
	ErrInputFlood    = errors.New("too many inputs (no token)")
)

const (
	// MaxInputAxis is the quantized stick range on the wire (-100..100).
	MaxInputAxis = 100
	// MaxLookCrad bounds the camera yaw on the wire (π in centiradians, rounded up).
	MaxLookCrad = 315
	// InputTokenMax caps how many inputs a player can bank (absorbs network bunching).
	InputTokenMax = 4
)

// SimPlayer is one character in the voyage simulation.
type SimPlayer struct {
	UserID  string
	Slot    int
	State   movement.State
	LastSeq int64
	Tokens  int
	// Look is the camera direction (radians from +X toward +Z) used for the vision cone.
	Look float64
}

// Sim is the authoritative movement state after the game starts.
type Sim struct {
	Tick    int64
	Players []SimPlayer
}

// NewSim places every lobby player at the spawn point of their slot (lobby order).
func NewSim(l Lobby, layout *movement.Layout) Sim {
	s := Sim{Players: make([]SimPlayer, len(l.Players))}
	for i, p := range l.Players {
		sp := layout.Spawns[i%len(layout.Spawns)]
		s.Players[i] = SimPlayer{
			UserID: p.UserID, Slot: i,
			State:  movement.State{X: sp[0], Z: sp[1], Level: "deck"},
			Tokens: InputTokenMax,
		}
	}
	return s
}

func (s Sim) copyPlayers() []SimPlayer { return append([]SimPlayer(nil), s.Players...) }

func (s Sim) index(userID string) int {
	for i, p := range s.Players {
		if p.UserID == userID {
			return i
		}
	}
	return -1
}

// AdvanceTick starts a new server tick: every player earns one input token.
func AdvanceTick(s Sim) Sim {
	players := s.copyPlayers()
	for i := range players {
		if players[i].Tokens < InputTokenMax {
			players[i].Tokens++
		}
	}
	return Sim{Tick: s.Tick + 1, Players: players}
}

// ApplyInput validates one INPUT_MOVE and moves the player by one tick.
// speedScale slows the player down (e.g. CarrySpeedScale while holding a shell).
func ApplyInput(s Sim, userID string, seq int64, ix, iz, look int, speedScale float64, layout *movement.Layout) (Sim, error) {
	i := s.index(userID)
	switch {
	case i < 0:
		return s, ErrUnknownPlayer
	case seq <= s.Players[i].LastSeq:
		return s, ErrStaleInput
	case ix < -MaxInputAxis || ix > MaxInputAxis || iz < -MaxInputAxis || iz > MaxInputAxis ||
		look < -MaxLookCrad || look > MaxLookCrad:
		return s, ErrBadInput
	case s.Players[i].Tokens <= 0:
		return s, ErrInputFlood
	}
	players := s.copyPlayers()
	p := &players[i]
	p.Tokens--
	p.LastSeq = seq
	p.Look = float64(look) / 100
	p.State = movement.StepScaled(p.State, movement.InputFromQuantized(ix, iz), movement.Dt, layout, speedScale)
	return Sim{Tick: s.Tick, Players: players}, nil
}

// RemovePlayer drops a player who left the match.
func RemovePlayer(s Sim, userID string) Sim {
	i := s.index(userID)
	if i < 0 {
		return s
	}
	players := append(s.copyPlayers()[:i], s.Players[i+1:]...)
	return Sim{Tick: s.Tick, Players: players}
}

// ResetInputSeq is used when a player reconnects with a new session: the new client
// starts its sequence numbers from 1 again.
func ResetInputSeq(s Sim, userID string) Sim {
	i := s.index(userID)
	if i < 0 {
		return s
	}
	players := s.copyPlayers()
	players[i].LastSeq = 0
	players[i].Tokens = InputTokenMax
	return Sim{Tick: s.Tick, Players: players}
}

// RespawnAll puts everyone back on their spawn point (after a meeting, §9).
func RespawnAll(s Sim, layout *movement.Layout) Sim {
	players := s.copyPlayers()
	for i := range players {
		sp := layout.Spawns[players[i].Slot%len(layout.Spawns)]
		players[i].State = movement.State{X: sp[0], Z: sp[1], Level: "deck"}
	}
	return Sim{Tick: s.Tick, Players: players}
}
