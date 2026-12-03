package rules

import "errors"

// Elimination rules (RAW_REQUIREMENT §8, R12). Ticks are at 20 Hz.
const (
	// KillRange is how close the saboteur must stand to the target (metres).
	KillRange = 1.5
	// KillCooldownTicks is the time between two eliminations by the same saboteur (30 s, R12).
	KillCooldownTicks = 30 * 20
	// KillGraceTicks blocks eliminations at match start and after each meeting (15 s, §8).
	KillGraceTicks = 15 * 20
	// KillFreezeTicks keeps the saboteur still after an elimination (~1 s animation, §8).
	KillFreezeTicks = 20
)

// Elimination errors (the handler logs and drops these).
var (
	ErrNotSaboteur   = errors.New("only a living saboteur can eliminate")
	ErrBadTarget     = errors.New("target is not a living sailor")
	ErrKillCooldown  = errors.New("elimination on cooldown")
	ErrOutOfRange    = errors.New("target out of range or not in sight")
	ErrMeetingActive = errors.New("not allowed during a meeting")
)

// KillCheck is everything the elimination rule needs, gathered by the handler.
type KillCheck struct {
	KillerRole, TargetRole Role
	KillerDead, TargetDead bool
	Tick, NextKillTick     int64
	Distance               float64
	SameLevel, LineOfSight bool
	MeetingActive          bool
}

// CanKill validates an elimination request. The server never trusts the client.
func CanKill(c KillCheck) error {
	switch {
	case c.MeetingActive:
		return ErrMeetingActive
	case c.KillerRole != RoleSaboteur || c.KillerDead:
		return ErrNotSaboteur
	case c.TargetRole != RoleSailor || c.TargetDead:
		return ErrBadTarget
	case c.Tick < c.NextKillTick:
		return ErrKillCooldown
	case !c.SameLevel || !c.LineOfSight || c.Distance > KillRange:
		return ErrOutOfRange
	}
	return nil
}

// Living counts the living players of each role (for win checks).
func Living(roles map[string]Role, dead map[string]bool) (sailors, saboteurs int) {
	for id, r := range roles {
		if dead[id] {
			continue
		}
		if r == RoleSaboteur {
			saboteurs++
		} else {
			sailors++
		}
	}
	return sailors, saboteurs
}
