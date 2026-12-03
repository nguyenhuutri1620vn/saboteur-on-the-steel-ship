package movement

import (
	"bytes"
	"math"
	"os"
	"testing"
)

func TestLayoutMatchesClient(t *testing.T) {
	client, err := os.ReadFile("../../client/src/shared/shipLayout.json")
	if err != nil {
		t.Skipf("client layout not available: %v", err)
	}
	if !bytes.Equal(client, shipLayoutJSON) {
		t.Fatal("server/movement/ship_layout.json differs from client/src/shared/shipLayout.json; copy the client file over")
	}
}

func TestDeadzoneDoesNotMove(t *testing.T) {
	s := State{X: -12, Z: -2.5, Level: "deck"}
	if got := Step(s, Input{X: 0.05}, Dt, ShipLayout); got != s {
		t.Fatalf("moved: %+v", got)
	}
}

func TestRunSpeedAndSnap(t *testing.T) {
	got := Step(State{X: -12, Z: -2.5, Level: "deck"}, InputFromQuantized(100, 0), Dt, ShipLayout)
	if got.X != SnapMm(-12+RunSpeed*Dt) || got.Z != -2.5 {
		t.Fatalf("got %+v", got)
	}
}

func TestStopsAtBridgeWall(t *testing.T) {
	s := State{X: -15, Z: 0, Level: "deck"}
	for i := 0; i < 100; i++ {
		s = Step(s, InputFromQuantized(0, -100), Dt, ShipLayout)
	}
	if math.Abs(s.Z-(-4.7+ShipLayout.PlayerRadius)) > 0.001 {
		t.Fatalf("z = %v", s.Z)
	}
}

func TestHatchGoesToHold(t *testing.T) {
	s := State{X: 5, Z: -4, Level: "deck"}
	for i := 0; i < 20 && s.Level == "deck"; i++ {
		s = Step(s, InputFromQuantized(0, 100), Dt, ShipLayout)
	}
	if s.Level != "hold" || ShipLayout.SpaceAt(s.Level, s.X, s.Z) != "hold" {
		t.Fatalf("state %+v", s)
	}
}

func TestSnapMmMatchesJS(t *testing.T) {
	// Math.floor(v*1000+0.5)/1000 in JS
	for v, want := range map[float64]float64{-2.5005: -2.5, 1.2345: 1.235, -0.0004: 0, 0.0005: 0.001} {
		if got := SnapMm(v); got != want {
			t.Errorf("SnapMm(%v) = %v want %v", v, got, want)
		}
	}
}
