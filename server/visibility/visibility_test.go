package visibility

import (
	"math"
	"testing"

	"steelmutiny/server/movement"
)

var L = movement.ShipLayout

func deck(x, z, look float64) Observer { return Observer{X: x, Z: z, Level: "deck", Look: look} }
func hold(x, z, look float64) Observer { return Observer{X: x, Z: z, Level: "hold", Look: look} }

func TestCone(t *testing.T) {
	// Open deck forward of the bridge, looking +X.
	v := deck(0, -4, 0)
	cases := []struct {
		name string
		t    Observer
		want bool
	}{
		{"straight ahead 10m", deck(10, -4, 0), true},
		{"55° off axis", deck(5, -4+5*math.Tan(55*math.Pi/180), 0), true},
		{"65° off axis", deck(3, -4+3*math.Tan(65*math.Pi/180), 0), false},
		{"behind, far", deck(-5, -4, 0), false},
		{"behind, inside bubble", deck(-2, -4, 0), true},
		{"beyond deck range", deck(19, -4, 0), false},
	}
	for _, c := range cases {
		if got := CanSee(v, c.t, L); got != c.want {
			t.Errorf("%s: got %v", c.name, got)
		}
	}
}

func TestConeWrapsAroundPi(t *testing.T) {
	v := deck(10, 3, math.Pi-0.1)
	if !CanSee(v, deck(5, 3.3, 0), L) {
		t.Fatal("target at angle ≈ π not seen when looking at π-0.1")
	}
}

func TestInteriorRangeIsShorter(t *testing.T) {
	v := Observer{X: -25, Z: -3, Level: "deck", Look: 0} // bridge
	if CanSee(v, Observer{X: -14, Z: -3, Level: "deck"}, L) {
		t.Fatal("saw 11 m away inside the bridge")
	}
	if !CanSee(v, Observer{X: -16, Z: -3, Level: "deck"}, L) {
		t.Fatal("did not see 9 m away inside the bridge")
	}
}

func TestDifferentSpacesOrLevels(t *testing.T) {
	// On deck right outside the port door, looking in: target on the bridge.
	if CanSee(deck(-11.25, -5.8, math.Pi/2), deck(-11.25, -3.5, 0), L) {
		t.Fatal("deck player saw into the bridge")
	}
	// Hold below the hatch vs deck above.
	if CanSee(deck(5, -2.5, math.Pi/2), hold(5, -1, 0), L) {
		t.Fatal("saw through the deck")
	}
}

func TestWallsBlockLowObjectsDoNot(t *testing.T) {
	// Hold shelf at x∈[-1,0], z∈[-6.5,0.5] (3 m tall) between two players.
	if CanSee(hold(-4, -3, 0), hold(3, -3, 0), L) {
		t.Fatal("saw through a shelf")
	}
	// Bridge: the meeting table (0.8 m) does not block sight.
	if !CanSee(Observer{X: -14, Z: 0, Level: "deck", Look: 0}, Observer{X: -8.5, Z: 0, Level: "deck"}, L) {
		t.Fatal("table blocked sight")
	}
	// The boiler (2.6 m) does.
	if CanSee(Observer{X: -24.5, Z: 0, Level: "deck", Look: 0}, Observer{X: -18.5, Z: 0, Level: "deck"}, L) {
		t.Fatal("saw through the boiler")
	}
}

func TestBubbleStillNeedsLineOfSight(t *testing.T) {
	// 1.6 m apart but a shelf between them.
	if CanSee(hold(-1.8, -3, math.Pi), hold(0.8, -3, 0), L) {
		t.Fatal("bubble saw through a shelf")
	}
}

func TestSegmentHitsBox(t *testing.T) {
	box := movement.Rect{0, 0, 1, 1}
	cases := []struct {
		x0, z0, x1, z1 float64
		want           bool
	}{
		{-1, 0.5, 2, 0.5, true},
		{-1, -1, 2, 2, true},
		{-1, 2, 2, 2, false},
		{-1, 0.5, -0.5, 0.5, false},
		{0.5, -1, 0.5, 2, true},
		{2, -1, 2, 2, false},
	}
	for _, c := range cases {
		if got := segmentHitsBox(c.x0, c.z0, c.x1, c.z1, box); got != c.want {
			t.Errorf("%+v: got %v", c, got)
		}
	}
}

func TestPowerCutShortensInteriorRange(t *testing.T) {
	viewer := Observer{X: 0, Z: 3, Level: "hold", Look: 0}
	target := Observer{X: 5, Z: 3, Level: "hold"}
	if !CanSee(viewer, target, movement.ShipLayout) {
		t.Fatal("normal interior range should see 5 m ahead")
	}
	if CanSeeRange(viewer, target, movement.ShipLayout, 3.5, DeckRange) {
		t.Fatal("power cut should hide 5 m ahead")
	}
}

func TestPowerCutShortensDeckRange(t *testing.T) {
	viewer := Observer{X: 8, Z: -5, Level: "deck", Look: 0}
	target := Observer{X: 16, Z: -5, Level: "deck"}
	if !CanSee(viewer, target, movement.ShipLayout) {
		t.Fatal("normal deck range should see 8 m ahead")
	}
	if CanSeeRange(viewer, target, movement.ShipLayout, InteriorRange, 6) {
		t.Fatal("power cut should hide 8 m ahead on deck")
	}
	if !CanSeeRange(viewer, Observer{X: 7, Z: -4.5, Level: "deck"}, movement.ShipLayout, InteriorRange, 6) {
		t.Fatal("the proximity bubble still works in the dark")
	}
}
