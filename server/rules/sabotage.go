package rules

import "errors"

// Sabotage ids (RAW_REQUIREMENT §7; the MVP has S01 and S03).
const (
	SabotageBoiler   = "S01" // critical: 45 s countdown, 2 players hold 2 valves
	SabotagePowerCut = "S03" // medium: interior goes dark until 5 breakers are reset
)

// Sabotage timings and limits (ticks at 20 Hz; R6, R7).
const (
	SabotageCooldownTicks = 30 * 20 // shared by the saboteur team
	SabotageGraceTicks    = 15 * 20 // none at match start or after a meeting
	BoilerTicks           = 45 * 20
	// ValveHoldTicks is how long both valves must be held together to fix S01.
	ValveHoldTicks = 20
	// Vision radius during a power cut (R6, extended 2026-12-11: the deck goes dark too).
	PowerCutRangeSailor       = 3.5
	PowerCutRangeSaboteur     = 7.0
	PowerCutDeckRangeSailor   = 6.0
	PowerCutDeckRangeSaboteur = 10.0
)

// Fix stations (in the shared layout).
const (
	StationBreakers = "breakers"
	StationValveA   = "valve-a"
	StationValveB   = "valve-b"
)

var (
	ErrSabotageCooldown = errors.New("sabotage on cooldown")
	ErrSabotageActive   = errors.New("that sabotage (or another critical one) is already active")
	ErrUnknownSabotage  = errors.New("unknown sabotage")
	ErrNothingToFix     = errors.New("nothing to fix here")
)

// Sabotages is the match's sabotage state.
type Sabotages struct {
	PowerCut   bool
	Boiler     bool
	BoilerEnds int64
	// Valves maps a valve station to the user holding it.
	Valves        map[string]string
	BothHeldSince int64 // tick both valves became held, or -1
	NextTick      int64 // shared cooldown: no sabotage before this tick
}

// NewSabotages starts a match (or a post-meeting voyage) with the grace period.
func NewSabotages(tick int64) Sabotages {
	return Sabotages{Valves: map[string]string{}, BothHeldSince: -1, NextTick: tick + SabotageGraceTicks}
}

// CriticalActive reports whether a critical sabotage is running (blocks the bell, §9).
func (s Sabotages) CriticalActive() bool { return s.Boiler }

// SabotageCheck is gathered by the handler.
type SabotageCheck struct {
	Role          Role
	Dead          bool
	MeetingActive bool
	Tick          int64
}

// StartSabotage validates and starts a sabotage. Ghost saboteurs may only trigger minor
// sabotages (§3); the MVP has none, so ghosts cannot sabotage.
func StartSabotage(s Sabotages, kind string, c SabotageCheck) (Sabotages, error) {
	switch {
	case c.MeetingActive:
		return s, ErrMeetingActive
	case c.Role != RoleSaboteur || c.Dead:
		return s, ErrNotSaboteur
	case c.Tick < s.NextTick:
		return s, ErrSabotageCooldown
	}
	next := s.clone()
	switch kind {
	case SabotagePowerCut:
		if s.PowerCut {
			return s, ErrSabotageActive
		}
		next.PowerCut = true
	case SabotageBoiler:
		if s.CriticalActive() {
			return s, ErrSabotageActive
		}
		next.Boiler = true
		next.BoilerEnds = c.Tick + BoilerTicks
		next.Valves = map[string]string{}
		next.BothHeldSince = -1
	default:
		return s, ErrUnknownSabotage
	}
	next.NextTick = c.Tick + SabotageCooldownTicks
	return next, nil
}

func (s Sabotages) clone() Sabotages {
	v := make(map[string]string, len(s.Valves))
	for k, u := range s.Valves {
		v[k] = u
	}
	s.Valves = v
	return s
}

// FixPowerCut resets the breakers.
func FixPowerCut(s Sabotages) (Sabotages, error) {
	if !s.PowerCut {
		return s, ErrNothingToFix
	}
	s = s.clone()
	s.PowerCut = false
	return s, nil
}

// SetValve makes userID hold (or release) a valve. A player holds at most one valve and
// a valve has at most one holder.
func SetValve(s Sabotages, station, userID string, hold bool, tick int64) (Sabotages, error) {
	if !s.Boiler || (station != StationValveA && station != StationValveB) {
		return s, ErrNothingToFix
	}
	next := s.clone()
	if hold {
		if cur, ok := next.Valves[station]; ok && cur != userID {
			return s, ErrSabotageActive
		}
		for st, u := range next.Valves {
			if u == userID {
				delete(next.Valves, st)
			}
		}
		next.Valves[station] = userID
	} else if next.Valves[station] == userID {
		delete(next.Valves, station)
	}
	both := next.Valves[StationValveA] != "" && next.Valves[StationValveB] != ""
	switch {
	case both && next.BothHeldSince < 0:
		next.BothHeldSince = tick
	case !both:
		next.BothHeldSince = -1
	}
	return next, nil
}

// ReleaseHolder drops every valve held by userID (left, died, walked away).
func ReleaseHolder(s Sabotages, userID string, tick int64) Sabotages {
	for st, u := range s.Valves {
		if u == userID {
			s, _ = SetValve(s, st, userID, false, tick)
		}
	}
	return s
}

// SabotageEvent is what AdvanceSabotages decided this tick.
type SabotageEvent int

const (
	SabotageNone SabotageEvent = iota
	BoilerFixed
	BoilerExploded
)

// AdvanceSabotages fixes the boiler once both valves were held long enough, or lets
// it explode when the countdown ends (saboteurs win, §4).
func AdvanceSabotages(s Sabotages, tick int64) (Sabotages, SabotageEvent) {
	if !s.Boiler {
		return s, SabotageNone
	}
	if s.BothHeldSince >= 0 && tick-s.BothHeldSince >= ValveHoldTicks {
		next := s.clone()
		next.Boiler = false
		next.Valves = map[string]string{}
		next.BothHeldSince = -1
		return next, BoilerFixed
	}
	if tick >= s.BoilerEnds {
		return s, BoilerExploded
	}
	return s, SabotageNone
}

// StopAll ends every sabotage (a meeting started, §9) and restarts the grace period.
func StopAll(s Sabotages, tick int64) Sabotages {
	return NewSabotages(tick)
}

// VisionRanges returns the (interior, deck) vision limits for a viewer of this role.
// A power cut shortens both; saboteurs see further in the dark.
func VisionRanges(s Sabotages, role Role, interior, deck float64) (float64, float64) {
	if !s.PowerCut {
		return interior, deck
	}
	if role == RoleSaboteur {
		return PowerCutRangeSaboteur, PowerCutDeckRangeSaboteur
	}
	return PowerCutRangeSailor, PowerCutDeckRangeSailor
}
