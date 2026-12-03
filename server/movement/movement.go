package movement

import "math"

// Config mirrors client/src/shared/gameConfig.ts (the parity golden file catches drift).
const (
	TickHz        = 20
	StickDeadzone = 0.1
	RunThreshold  = 0.7
	WalkSpeed     = 2.2
	RunSpeed      = 4.5
	pushPasses    = 3
)

// Dt is one tick in seconds.
const Dt = 1.0 / TickHz

// State is a character's position on a level.
type State struct {
	X, Z    float64
	Level   string
	Heading float64 // radians from +X toward +Z; cosmetic, not part of parity
}

// Input is the desired movement in ship-local axes, magnitude 0..1.
type Input struct{ X, Z float64 }

// InputFromQuantized converts the wire format (-100..100) to an Input.
func InputFromQuantized(ix, iz int) Input {
	return Input{X: float64(ix) / 100, Z: float64(iz) / 100}
}

// SnapMm rounds to whole millimetres, exactly like snapMm in movement.ts.
// float64(...) around the product stops the compiler fusing it into an FMA on ARM64.
func SnapMm(v float64) float64 {
	return math.Floor(float64(v*1000)+0.5) / 1000
}

// Step is the Go port of stepMovement in client/src/physics/movement.ts.
// Keep the two line-by-line identical. Every a*b+c is written as float64(a*b)+c.
func Step(s State, in Input, dt float64, layout *Layout) State {
	return StepScaled(s, in, dt, layout, 1)
}

// StepScaled is Step with a speed multiplier (e.g. 0.6 while carrying a shell),
// matching stepMovement's speedScale argument.
func StepScaled(s State, in Input, dt float64, layout *Layout, speedScale float64) State {
	mag := math.Sqrt(float64(in.X*in.X) + float64(in.Z*in.Z))
	if mag < StickDeadzone {
		return s
	}
	speed := RunSpeed
	if mag < RunThreshold {
		speed = WalkSpeed
	}
	speed *= speedScale
	dx := in.X / mag * speed * dt
	dz := in.Z / mag * speed * dt
	heading := math.Atan2(dz, dx)

	var walls []Wall
	if lv := layout.FindLevel(s.Level); lv != nil {
		walls = lv.Walls
	}
	r := layout.PlayerRadius
	steps := math.Max(1, math.Ceil(math.Max(math.Abs(dx), math.Abs(dz))/float64(r*0.5)))
	x, z := s.X, s.Z
	for i := 0.0; i < steps; i++ {
		x += dx / steps
		z += dz / steps
		x, z = pushOut(x, z, r, walls)
	}

	for _, t := range layout.Transitions {
		if t.From == s.Level && InsideRect(t.Rect, x, z) {
			return State{X: SnapMm(t.Arrive[0]), Z: SnapMm(t.Arrive[1]), Level: t.To, Heading: heading}
		}
	}
	return State{X: SnapMm(x), Z: SnapMm(z), Level: s.Level, Heading: heading}
}

func pushOut(x, z, r float64, walls []Wall) (float64, float64) {
	for pass := 0; pass < pushPasses; pass++ {
		moved := false
		for _, w := range walls {
			x0, z0, x1, z1 := w.Box[0], w.Box[1], w.Box[2], w.Box[3]
			cx := math.Min(math.Max(x, x0), x1)
			cz := math.Min(math.Max(z, z0), z1)
			ox := x - cx
			oz := z - cz
			d2 := float64(ox*ox) + float64(oz*oz)
			if d2 >= float64(r*r) {
				continue
			}
			moved = true
			if d2 > 1e-12 {
				d := math.Sqrt(d2)
				x = cx + float64(ox/d*r)
				z = cz + float64(oz/d*r)
			} else {
				left := x - x0
				right := x1 - x
				down := z - z0
				up := z1 - z
				m := math.Min(math.Min(left, right), math.Min(down, up))
				switch m {
				case left:
					x = x0 - r
				case right:
					x = x1 + r
				case down:
					z = z0 - r
				default:
					z = z1 + r
				}
			}
		}
		if !moved {
			break
		}
	}
	return x, z
}
