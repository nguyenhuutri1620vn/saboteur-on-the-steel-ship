package rules

import (
	"errors"
	"fmt"
	"testing"
)

func mustJoin(t *testing.T, l Lobby, user, session, name string) Lobby {
	t.Helper()
	next, _, err := Join(l, user, session, name)
	if err != nil {
		t.Fatalf("Join(%s): %v", user, err)
	}
	return next
}

func names(l Lobby) []string {
	out := make([]string, len(l.Players))
	for i, p := range l.Players {
		out[i] = p.Name
	}
	return out
}

func TestFirstJoinerBecomesHost(t *testing.T) {
	l := NewLobby("ABC234", 2)
	l = mustJoin(t, l, "u1", "s1", "Ann")
	l = mustJoin(t, l, "u2", "s2", "Bob")
	if l.HostID != "u1" {
		t.Fatalf("host = %q", l.HostID)
	}
	if l.Phase != PhaseLobby || len(l.Players) != 2 {
		t.Fatalf("lobby = %+v", l)
	}
}

func TestJoinSanitizesAndDedupesNames(t *testing.T) {
	l := NewLobby("ABC234", 2)
	l = mustJoin(t, l, "u1", "s1", " Ann ")
	l = mustJoin(t, l, "u2", "s2", "ann")
	l = mustJoin(t, l, "u3", "s3", "ANN")
	l = mustJoin(t, l, "u4", "s4", "1234567890123456")
	l = mustJoin(t, l, "u5", "s5", "1234567890123456")
	want := []string{"Ann", "ann 2", "ANN 3", "1234567890123456", "12345678901234 2"}
	if fmt.Sprint(names(l)) != fmt.Sprint(want) {
		t.Fatalf("names = %q want %q", names(l), want)
	}
}

func TestJoinRejectsInvalidName(t *testing.T) {
	_, _, err := Join(NewLobby("ABC234", 2), "u1", "s1", "  ")
	if !errors.Is(err, ErrInvalidName) {
		t.Fatalf("err = %v", err)
	}
}

func TestJoinRejectsWhenFull(t *testing.T) {
	l := NewLobby("ABC234", 2)
	for i := 0; i < MaxPlayers; i++ {
		l = mustJoin(t, l, fmt.Sprintf("u%d", i), fmt.Sprintf("s%d", i), fmt.Sprintf("P%d", i))
	}
	if err := CanJoin(l, "extra"); !errors.Is(err, ErrRoomFull) {
		t.Fatalf("CanJoin err = %v", err)
	}
	if _, _, err := Join(l, "extra", "sx", "X"); !errors.Is(err, ErrRoomFull) {
		t.Fatalf("Join err = %v", err)
	}
	// A member rejoining a full room is allowed.
	if err := CanJoin(l, "u3"); err != nil {
		t.Fatalf("rejoin CanJoin err = %v", err)
	}
}

func TestRejoinReplacesSessionKeepsNameAndOrder(t *testing.T) {
	l := NewLobby("ABC234", 2)
	l = mustJoin(t, l, "u1", "s1", "Ann")
	l = mustJoin(t, l, "u2", "s2", "Bob")
	next, replaced, err := Join(l, "u1", "s1b", "Other")
	if err != nil {
		t.Fatal(err)
	}
	if replaced != "s1" {
		t.Fatalf("replaced = %q", replaced)
	}
	p := next.Players[0]
	if p.UserID != "u1" || p.SessionID != "s1b" || p.Name != "Ann" || len(next.Players) != 2 {
		t.Fatalf("players = %+v", next.Players)
	}
}

func TestJoinRejectedAfterStart(t *testing.T) {
	l := NewLobby("ABC234", 2)
	l = mustJoin(t, l, "u1", "s1", "Ann")
	l = mustJoin(t, l, "u2", "s2", "Bob")
	l, err := Start(l, "u1")
	if err != nil {
		t.Fatal(err)
	}
	if err := CanJoin(l, "u3"); !errors.Is(err, ErrAlreadyStarted) {
		t.Fatalf("err = %v", err)
	}
	if _, _, err := Join(l, "u3", "s3", "Cid"); !errors.Is(err, ErrAlreadyStarted) {
		t.Fatalf("err = %v", err)
	}
}

func TestLeaveIgnoresStaleSession(t *testing.T) {
	l := NewLobby("ABC234", 2)
	l = mustJoin(t, l, "u1", "s1", "Ann")
	l, _, _ = Join(l, "u1", "s1b", "Ann")
	next, removed := Leave(l, "u1", "s1")
	if removed || len(next.Players) != 1 {
		t.Fatalf("stale leave removed player: %+v", next)
	}
	next, removed = Leave(next, "u1", "s1b")
	if !removed || len(next.Players) != 0 || next.HostID != "" {
		t.Fatalf("leave failed: %+v", next)
	}
}

func TestHostMigratesToEarliestJoiner(t *testing.T) {
	l := NewLobby("ABC234", 2)
	l = mustJoin(t, l, "u1", "s1", "Ann")
	l = mustJoin(t, l, "u2", "s2", "Bob")
	l = mustJoin(t, l, "u3", "s3", "Cid")
	l, _ = Leave(l, "u2", "s2")
	l, _ = Leave(l, "u1", "s1")
	if l.HostID != "u3" {
		t.Fatalf("host = %q", l.HostID)
	}
}

func TestStartValidation(t *testing.T) {
	l := NewLobby("ABC234", 3)
	l = mustJoin(t, l, "u1", "s1", "Ann")
	l = mustJoin(t, l, "u2", "s2", "Bob")
	if _, err := Start(l, "u2"); !errors.Is(err, ErrNotHost) {
		t.Fatalf("non-host err = %v", err)
	}
	if _, err := Start(l, "u1"); !errors.Is(err, ErrNotEnoughPlayers) {
		t.Fatalf("few players err = %v", err)
	}
	l = mustJoin(t, l, "u3", "s3", "Cid")
	started, err := Start(l, "u1")
	if err != nil || started.Phase != PhaseStarted {
		t.Fatalf("start = %+v, %v", started, err)
	}
	if _, err := Start(started, "u1"); !errors.Is(err, ErrAlreadyStarted) {
		t.Fatalf("double start err = %v", err)
	}
}

func TestFunctionsDoNotMutateInput(t *testing.T) {
	l := NewLobby("ABC234", 2)
	l = mustJoin(t, l, "u1", "s1", "Ann")
	l = mustJoin(t, l, "u2", "s2", "Bob")
	before := fmt.Sprintf("%+v", l)
	_, _, _ = Join(l, "u1", "sX", "Ann")
	_, _ = Leave(l, "u1", "s1")
	_, _ = Start(l, "u1")
	if after := fmt.Sprintf("%+v", l); after != before {
		t.Fatalf("input mutated:\n%s\n%s", before, after)
	}
}

func TestMinPlayersFor(t *testing.T) {
	if MinPlayersFor(true) != MinPlayersDev || MinPlayersFor(false) != MinPlayersProd {
		t.Fatal("MinPlayersFor wrong")
	}
}

func TestDisconnectKeepsSlotUntilDropped(t *testing.T) {
	l := NewLobby("ABC234", 2)
	l, _, _ = Join(l, "u1", "s1", "Ann")
	l, _, _ = Join(l, "u2", "s2", "Bob")
	l, _ = Start(l, "u1")
	if _, ok := Disconnect(l, "u2", "old"); ok {
		t.Fatal("stale session disconnected the player")
	}
	l, ok := Disconnect(l, "u2", "s2")
	if !ok || len(l.Players) != 2 || l.Players[1].SessionID != "" {
		t.Fatalf("disconnect: %+v", l.Players)
	}
	if err := CanJoin(l, "u2"); err != nil {
		t.Fatalf("member cannot rejoin: %v", err)
	}
	back, old, err := Join(l, "u2", "s3", "Bob")
	if err != nil || old != "" || back.Players[1].SessionID != "s3" {
		t.Fatalf("rejoin: %v %q", err, old)
	}
	dropped := DropDisconnected(l)
	if len(dropped.Players) != 1 || dropped.Players[0].UserID != "u1" {
		t.Fatalf("drop: %+v", dropped.Players)
	}
}

func TestExpiredDisconnects(t *testing.T) {
	d := map[string]int64{"b": 100, "a": 100, "c": 101}
	if got := ExpiredDisconnects(d, 99); len(got) != 0 {
		t.Fatalf("early: %v", got)
	}
	if got := ExpiredDisconnects(d, 100); len(got) != 2 || got[0] != "a" || got[1] != "b" {
		t.Fatalf("at deadline: %v", got)
	}
}
