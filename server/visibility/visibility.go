// Package visibility decides which players a client may receive (RAW_REQUIREMENT §10,
// §15 R5). It is pure: no Nakama types, so every rule is unit tested.
package visibility

import (
	"math"

	"steelmutiny/server/movement"
)

// R5 constants.
const (
	DeckRange         = 18.0
	InteriorRange     = 10.0
	BubbleRadius      = 2.5
	ConeHalfAngle     = 60 * math.Pi / 180 // 120° cone
	OccluderMinHeight = 1.5                // walls lower than this (rails, tables) do not block sight
)

// Observer is what visibility needs to know about a player.
type Observer struct {
	X, Z  float64
	Level string
	// Look is the camera direction in radians from +X toward +Z (only used for the viewer).
	Look float64
}

// CanSee reports whether viewer may see target: same space AND clear line of sight AND
// (inside the bubble OR inside the cone and range for that space).
func CanSee(viewer, target Observer, layout *movement.Layout) bool {
	return CanSeeRange(viewer, target, layout, InteriorRange, DeckRange)
}

// CanSeeRange is CanSee with different interior and deck ranges (power cut, R6). The
// bubble is unchanged.
func CanSeeRange(viewer, target Observer, layout *movement.Layout, interiorRange, deckRange float64) bool {
	if viewer.Level != target.Level {
		return false
	}
	space := layout.SpaceAt(viewer.Level, viewer.X, viewer.Z)
	if space == "" || space != layout.SpaceAt(target.Level, target.X, target.Z) {
		return false
	}
	dx := target.X - viewer.X
	dz := target.Z - viewer.Z
	dist := math.Hypot(dx, dz)
	if dist > BubbleRadius {
		limit := interiorRange
		if space == "deck" {
			limit = deckRange
		}
		if dist > limit || !inCone(viewer.Look, dx, dz) {
			return false
		}
	}
	return lineOfSight(viewer, target, layout)
}

// ClearLine reports whether nothing tall blocks the straight line between a and b
// (same level assumed). Used for eliminations and reports.
func ClearLine(a, b Observer, layout *movement.Layout) bool {
	return a.Level == b.Level && lineOfSight(a, b, layout)
}

func inCone(look, dx, dz float64) bool {
	diff := math.Atan2(dz, dx) - look
	diff = math.Mod(diff+3*math.Pi, 2*math.Pi) - math.Pi // wrap to [-π, π)
	return math.Abs(diff) <= ConeHalfAngle
}

func lineOfSight(a, b Observer, layout *movement.Layout) bool {
	lv := layout.FindLevel(a.Level)
	if lv == nil {
		return false
	}
	for _, w := range lv.Walls {
		if w.H >= OccluderMinHeight && segmentHitsBox(a.X, a.Z, b.X, b.Z, w.Box) {
			return false
		}
	}
	return true
}

// segmentHitsBox uses the slab method: clip the segment against the box's x and z ranges.
func segmentHitsBox(x0, z0, x1, z1 float64, box movement.Rect) bool {
	tmin, tmax := 0.0, 1.0
	for _, axis := range [2][4]float64{{x0, x1, box[0], box[2]}, {z0, z1, box[1], box[3]}} {
		p, q, lo, hi := axis[0], axis[1], axis[2], axis[3]
		d := q - p
		if math.Abs(d) < 1e-12 {
			if p < lo || p > hi {
				return false
			}
			continue
		}
		t1 := (lo - p) / d
		t2 := (hi - p) / d
		if t1 > t2 {
			t1, t2 = t2, t1
		}
		tmin = math.Max(tmin, t1)
		tmax = math.Min(tmax, t2)
		if tmin > tmax {
			return false
		}
	}
	return true
}
