package rules

import (
	"errors"
	"testing"

	"steelmutiny/server/movement"
)

func startedSim(t *testing.T) Sim {
	t.Helper()
	l := NewLobby("ABC234", 2)
	l = mustJoin(t, l, "u1", "s1", "Ann")
	l = mustJoin(t, l, "u2", "s2", "Bob")
	return NewSim(l, movement.ShipLayout)
}

func TestNewSimUsesSpawnsInSlotOrder(t *testing.T) {
	s := startedSim(t)
	for i, p := range s.Players {
		sp := movement.ShipLayout.Spawns[i]
		if p.Slot != i || p.State.X != sp[0] || p.State.Z != sp[1] || p.State.Level != "deck" {
			t.Fatalf("player %d = %+v", i, p)
		}
		if movement.ShipLayout.SpaceAt(p.State.Level, p.State.X, p.State.Z) != "bridge" {
			t.Fatal("spawn not on the bridge")
		}
	}
}

func TestApplyInputMovesWithSharedFunction(t *testing.T) {
	s := startedSim(t)
	before := s.Players[0].State
	s, err := ApplyInput(s, "u1", 1, 100, 0, 0, 1, movement.ShipLayout)
	if err != nil {
		t.Fatal(err)
	}
	want := movement.Step(before, movement.InputFromQuantized(100, 0), movement.Dt, movement.ShipLayout)
	if s.Players[0].State != want || s.Players[0].LastSeq != 1 {
		t.Fatalf("got %+v want %+v", s.Players[0], want)
	}
	if s.Players[1].State != startedSim(t).Players[1].State {
		t.Fatal("other player moved")
	}
}

func TestApplyInputValidation(t *testing.T) {
	s := startedSim(t)
	s, _ = ApplyInput(s, "u1", 5, 0, 0, 0, 1, movement.ShipLayout)
	cases := []struct {
		user   string
		seq    int64
		ix, iz int
		want   error
	}{
		{"nobody", 6, 0, 0, ErrUnknownPlayer},
		{"u1", 5, 0, 0, ErrStaleInput},
		{"u1", 4, 0, 0, ErrStaleInput},
		{"u1", 6, 101, 0, ErrBadInput},
		{"u1", 6, 0, -101, ErrBadInput},
	}
	if _, err := ApplyInput(s, "u1", 6, 0, 0, 316, 1, movement.ShipLayout); !errors.Is(err, ErrBadInput) {
		t.Errorf("look out of range: err = %v", err)
	}
	for _, c := range cases {
		if _, err := ApplyInput(s, c.user, c.seq, c.ix, c.iz, 0, 1, movement.ShipLayout); !errors.Is(err, c.want) {
			t.Errorf("%+v: err = %v", c, err)
		}
	}
}

func TestInputTokensStopSpeedHacks(t *testing.T) {
	s := startedSim(t)
	var err error
	seq := int64(0)
	for i := 0; i < InputTokenMax; i++ {
		seq++
		if s, err = ApplyInput(s, "u1", seq, 100, 0, 0, 1, movement.ShipLayout); err != nil {
			t.Fatalf("input %d: %v", i, err)
		}
	}
	seq++
	if _, err = ApplyInput(s, "u1", seq, 100, 0, 0, 1, movement.ShipLayout); !errors.Is(err, ErrInputFlood) {
		t.Fatalf("err = %v", err)
	}
	s = AdvanceTick(s)
	if s.Tick != 1 {
		t.Fatal("tick not advanced")
	}
	if _, err = ApplyInput(s, "u1", seq, 100, 0, 0, 1, movement.ShipLayout); err != nil {
		t.Fatalf("after refill: %v", err)
	}
}

func TestTokensCapped(t *testing.T) {
	s := startedSim(t)
	for i := 0; i < 10; i++ {
		s = AdvanceTick(s)
	}
	if s.Players[0].Tokens != InputTokenMax {
		t.Fatalf("tokens = %d", s.Players[0].Tokens)
	}
}

func TestRemovePlayer(t *testing.T) {
	s := RemovePlayer(startedSim(t), "u1")
	if len(s.Players) != 1 || s.Players[0].UserID != "u2" || s.Players[0].Slot != 1 {
		t.Fatalf("players = %+v", s.Players)
	}
	if got := RemovePlayer(s, "nobody"); len(got.Players) != 1 {
		t.Fatal("removing unknown changed sim")
	}
}

func TestApplyInputStoresLook(t *testing.T) {
	s, err := ApplyInput(startedSim(t), "u1", 1, 0, 0, -157, 1, movement.ShipLayout)
	if err != nil || s.Players[0].Look != -1.57 {
		t.Fatalf("look = %v, %v", s.Players[0].Look, err)
	}
}

func TestResetInputSeq(t *testing.T) {
	s, _ := ApplyInput(startedSim(t), "u1", 50, 0, 0, 0, 1, movement.ShipLayout)
	s = ResetInputSeq(s, "u1")
	if _, err := ApplyInput(s, "u1", 1, 0, 0, 0, 1, movement.ShipLayout); err != nil {
		t.Fatalf("seq 1 after reset: %v", err)
	}
}

func TestRespawnAll(t *testing.T) {
	s := NewSim(Lobby{Players: []LobbyPlayer{{UserID: "a"}, {UserID: "b"}}}, movement.ShipLayout)
	moved := s.copyPlayers()
	moved[1].State = movement.State{X: 5, Z: 3, Level: "hold"}
	s.Players = moved
	r := RespawnAll(s, movement.ShipLayout)
	sp := movement.ShipLayout.Spawns[1]
	if r.Players[1].State != (movement.State{X: sp[0], Z: sp[1], Level: "deck"}) || s.Players[1].State.Level != "hold" {
		t.Fatalf("respawn %+v (input mutated: %v)", r.Players[1].State, s.Players[1].State.Level != "hold")
	}
}
