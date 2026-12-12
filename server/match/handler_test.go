package match

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"math"
	"testing"

	"github.com/heroiclabs/nakama-common/runtime"

	"steelmutiny/server/movement"
	"steelmutiny/server/protocol"
	"steelmutiny/server/rules"
)

// --- fakes ---

type fakePresence struct{ user, session string }

func (p fakePresence) GetHidden() bool                   { return false }
func (p fakePresence) GetPersistence() bool              { return false }
func (p fakePresence) GetUsername() string               { return p.user }
func (p fakePresence) GetStatus() string                 { return "" }
func (p fakePresence) GetReason() runtime.PresenceReason { return 0 }
func (p fakePresence) GetUserId() string                 { return p.user }
func (p fakePresence) GetSessionId() string              { return p.session }
func (p fakePresence) GetNodeId() string                 { return "node" }

type fakeData struct {
	fakePresence
	op   int64
	data []byte
}

func (d fakeData) GetOpCode() int64      { return d.op }
func (d fakeData) GetData() []byte       { return d.data }
func (d fakeData) GetReliable() bool     { return true }
func (d fakeData) GetReceiveTime() int64 { return 0 }

type sent struct {
	op   int64
	data []byte
	to   []runtime.Presence
}

type fakeDispatcher struct {
	sent   []sent
	kicked []string
	labels []string
}

func (d *fakeDispatcher) BroadcastMessage(op int64, data []byte, to []runtime.Presence, _ runtime.Presence, _ bool) error {
	d.sent = append(d.sent, sent{op, data, to})
	return nil
}
func (d *fakeDispatcher) BroadcastMessageDeferred(op int64, data []byte, to []runtime.Presence, s runtime.Presence, r bool) error {
	return d.BroadcastMessage(op, data, to, s, r)
}
func (d *fakeDispatcher) MatchKick(ps []runtime.Presence) error {
	for _, p := range ps {
		d.kicked = append(d.kicked, p.GetSessionId())
	}
	return nil
}
func (d *fakeDispatcher) MatchLabelUpdate(l string) error { d.labels = append(d.labels, l); return nil }

func (d *fakeDispatcher) last(op int64) *sent {
	for i := len(d.sent) - 1; i >= 0; i-- {
		if d.sent[i].op == op {
			return &d.sent[i]
		}
	}
	return nil
}

type nopLogger struct{}

func (nopLogger) Debug(string, ...interface{})                       {}
func (nopLogger) Info(string, ...interface{})                        {}
func (nopLogger) Warn(string, ...interface{})                        {}
func (nopLogger) Error(string, ...interface{})                       {}
func (l nopLogger) WithField(string, interface{}) runtime.Logger     { return l }
func (l nopLogger) WithFields(map[string]interface{}) runtime.Logger { return l }
func (nopLogger) Fields() map[string]interface{}                     { return nil }

// --- harness ---

type room struct {
	t     *testing.T
	h     *handler
	reg   *Registry
	d     *fakeDispatcher
	state interface{}
	ctx   context.Context
}

func newRoom(t *testing.T, minPlayers int) *room {
	return newRoomWith(t, minPlayers, false)
}

func newRoomWith(t *testing.T, minPlayers int, devMode bool) *room {
	reg := NewRegistry()
	reg.Put("ABC234", "match-1")
	m, _ := NewHandler(reg)(context.Background(), nopLogger{}, nil, nil)
	ctx := context.WithValue(context.Background(), runtime.RUNTIME_CTX_MATCH_ID, "match-1") //nolint:staticcheck // Nakama uses string keys
	state, rate, lbl := m.MatchInit(ctx, nopLogger{}, nil, nil, map[string]interface{}{ParamCode: "ABC234", ParamMinPlayers: minPlayers, ParamDevMode: devMode})
	if rate != TickRate {
		t.Fatalf("tick rate %d", rate)
	}
	if lbl != `{"code":"ABC234","open":true}` {
		t.Fatalf("label %s", lbl)
	}
	h := m.(*handler)
	h.intn = func(int) int { return 0 } // deterministic saboteur pick in tests
	return &room{t: t, h: h, reg: reg, d: &fakeDispatcher{}, state: state, ctx: ctx}
}

func (r *room) attempt(p fakePresence, name string) (bool, string) {
	s, ok, reason := r.h.MatchJoinAttempt(r.ctx, nopLogger{}, nil, nil, r.d, 0, r.state, p, map[string]string{"name": name})
	r.state = s
	return ok, reason
}

func (r *room) join(p fakePresence, name string) {
	r.t.Helper()
	if ok, reason := r.attempt(p, name); !ok {
		r.t.Fatalf("attempt rejected: %s", reason)
	}
	r.state = r.h.MatchJoin(r.ctx, nopLogger{}, nil, nil, r.d, 0, r.state, []runtime.Presence{p})
}

func (r *room) leave(p fakePresence) {
	r.state = r.h.MatchLeave(r.ctx, nopLogger{}, nil, nil, r.d, 0, r.state, []runtime.Presence{p})
}

func (r *room) loop(msgs ...runtime.MatchData) {
	r.state = r.h.MatchLoop(r.ctx, nopLogger{}, nil, nil, r.d, 0, r.state, msgs)
}

func (r *room) lobby() protocol.LobbyState {
	r.t.Helper()
	s := r.d.last(protocol.OpStateLobby)
	if s == nil {
		r.t.Fatal("no STATE_LOBBY sent")
	}
	if s.to != nil {
		r.t.Fatal("STATE_LOBBY must go to everyone")
	}
	var ls protocol.LobbyState
	if err := json.Unmarshal(s.data, &ls); err != nil {
		r.t.Fatal(err)
	}
	return ls
}

var (
	ann = fakePresence{"u1", "s1"}
	bob = fakePresence{"u2", "s2"}
)

// --- tests ---

func TestJoinBroadcastsLobbyState(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	ls := r.lobby()
	if ls.Code != "ABC234" || ls.Phase != "lobby" || ls.HostID != "u1" || ls.MinPlayers != 2 || ls.MaxPlayers != 10 {
		t.Fatalf("lobby = %+v", ls)
	}
	if len(ls.Players) != 2 || ls.Players[1] != (protocol.LobbyPlayer{ID: "u2", Name: "Bob", Connected: true}) {
		t.Fatalf("players = %+v", ls.Players)
	}
}

func TestJoinAttemptRejectsEmptyName(t *testing.T) {
	r := newRoom(t, 2)
	if ok, reason := r.attempt(ann, "   "); ok || reason == "" {
		t.Fatalf("ok=%v reason=%q", ok, reason)
	}
}

func TestOverflowJoinIsKicked(t *testing.T) {
	r := newRoom(t, 2)
	var extra []fakePresence
	for i := 0; i < 11; i++ {
		p := fakePresence{string(rune('a' + i)), string(rune('A' + i))}
		if ok, _ := r.attempt(p, "P"); !ok {
			t.Fatalf("attempt %d rejected (all attempts pass before any join)", i)
		}
		extra = append(extra, p)
	}
	ps := make([]runtime.Presence, len(extra))
	for i, p := range extra {
		ps[i] = p
	}
	r.state = r.h.MatchJoin(r.ctx, nopLogger{}, nil, nil, r.d, 0, r.state, ps)
	if len(r.lobby().Players) != 10 || len(r.d.kicked) != 1 || r.d.kicked[0] != "K" {
		t.Fatalf("players=%d kicked=%v", len(r.lobby().Players), r.d.kicked)
	}
}

func TestRejoinKicksOldSessionAndStaleLeaveIgnored(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	ann2 := fakePresence{"u1", "s1b"}
	r.join(ann2, "Ann")
	if len(r.d.kicked) != 1 || r.d.kicked[0] != "s1" {
		t.Fatalf("kicked = %v", r.d.kicked)
	}
	r.leave(ann) // the kicked session's leave event
	if len(r.lobby().Players) != 1 {
		t.Fatal("stale leave removed the player")
	}
	// Messages from the old session are dropped.
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	if r.d.last(protocol.OpGameError) != nil || r.d.last(protocol.OpGameStarted) != nil {
		t.Fatal("old session message was handled")
	}
}

func TestNonHostStartGetsErrorOnlyToSender(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	r.loop(fakeData{bob, protocol.OpGameStart, nil})
	e := r.d.last(protocol.OpGameError)
	if e == nil || len(e.to) != 1 || e.to[0].GetSessionId() != "s2" {
		t.Fatalf("error = %+v", e)
	}
	var ge protocol.GameError
	_ = json.Unmarshal(e.data, &ge)
	if ge.Code != protocol.ErrCodeNotHost {
		t.Fatalf("code = %q", ge.Code)
	}
	if r.d.last(protocol.OpGameStarted) != nil {
		t.Fatal("game started")
	}
}

func TestStartNeedsMinPlayers(t *testing.T) {
	r := newRoom(t, 3)
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	var ge protocol.GameError
	_ = json.Unmarshal(r.d.last(protocol.OpGameError).data, &ge)
	if ge.Code != protocol.ErrCodeNotEnoughPlayers {
		t.Fatalf("code = %q", ge.Code)
	}
}

func TestHostStartBroadcastsAndClosesRoom(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	if s := r.d.last(protocol.OpGameStarted); s == nil || s.to != nil {
		t.Fatalf("GAME_STARTED = %+v", s)
	}
	if r.lobby().Phase != "started" {
		t.Fatal("phase not started")
	}
	if len(r.d.labels) != 1 || r.d.labels[0] != `{"code":"ABC234","open":false}` {
		t.Fatalf("labels = %v", r.d.labels)
	}
	if ok, reason := r.attempt(fakePresence{"u3", "s3"}, "Cid"); ok || reason != "Game already started" {
		t.Fatalf("late join ok=%v reason=%q", ok, reason)
	}
}

func TestGarbageMessagesAreDropped(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	before := len(r.d.sent)
	r.loop(
		fakeData{ann, 9999, []byte("{{{")},
		fakeData{fakePresence{"intruder", "sx"}, protocol.OpGameStart, nil},
	)
	if len(r.d.sent) != before {
		t.Fatalf("unexpected messages: %+v", r.d.sent[before:])
	}
}

func TestHostLeaveMigratesHost(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	r.leave(ann)
	if ls := r.lobby(); ls.HostID != "u2" || len(ls.Players) != 1 {
		t.Fatalf("lobby = %+v", ls)
	}
}

func TestEmptyRoomTerminatesAndClearsRegistry(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	r.leave(ann)
	for i := 0; i < EmptyRoomTimeoutTicks-1; i++ {
		r.loop()
		if r.state == nil {
			t.Fatalf("terminated early at tick %d", i)
		}
	}
	r.loop()
	if r.state != nil {
		t.Fatal("room did not terminate")
	}
	if _, ok := r.reg.Get("ABC234"); ok {
		t.Fatal("registry still has the code")
	}
}

func TestPlayersResetEmptyTimer(t *testing.T) {
	r := newRoom(t, 2)
	for i := 0; i < EmptyRoomTimeoutTicks-1; i++ {
		r.loop()
	}
	r.join(ann, "Ann")
	r.loop()
	r.leave(ann)
	r.loop()
	if r.state == nil {
		t.Fatal("timer was not reset by a join")
	}
}

func TestTerminateClearsRegistry(t *testing.T) {
	r := newRoom(t, 2)
	r.h.MatchTerminate(r.ctx, nopLogger{}, nil, nil, r.d, 0, r.state, 0)
	if _, ok := r.reg.Get("ABC234"); ok {
		t.Fatal("registry still has the code")
	}
}

func TestRegistry(t *testing.T) {
	reg := NewRegistry()
	if !reg.Reserve("AAAAAA") || reg.Reserve("AAAAAA") {
		t.Fatal("reserve")
	}
	if _, ok := reg.Get("AAAAAA"); ok {
		t.Fatal("reservation must not be found")
	}
	reg.Put("AAAAAA", "m1")
	reg.Remove("AAAAAA", "other")
	if id, ok := reg.Get("AAAAAA"); !ok || id != "m1" {
		t.Fatal("remove with wrong id deleted the entry")
	}
	reg.Remove("AAAAAA", "m1")
	if _, ok := reg.Get("AAAAAA"); ok {
		t.Fatal("not removed")
	}
}

// --- in-game (M3) ---

func startedRoom(t *testing.T) *room {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	return r
}

func snapshotsTo(d *fakeDispatcher, session string) [][]int64 {
	var out [][]int64
	for _, s := range d.sent {
		if s.op == protocol.OpStateSnapshot && len(s.to) == 1 && s.to[0].GetSessionId() == session {
			var v []int64
			_ = json.Unmarshal(s.data, &v)
			out = append(out, v)
		}
	}
	return out
}

func TestGameStartedListsPlayersInSlotOrder(t *testing.T) {
	r := startedRoom(t)
	var gs protocol.GameStarted
	if err := json.Unmarshal(r.d.last(protocol.OpGameStarted).data, &gs); err != nil {
		t.Fatal(err)
	}
	if len(gs.Players) != 2 || gs.Players[0].ID != "u1" || gs.Players[1].ID != "u2" {
		t.Fatalf("players = %+v", gs.Players)
	}
}

func TestSnapshotsGoToEachPlayerWithOwnAck(t *testing.T) {
	r := startedRoom(t)
	r.loop(fakeData{ann, protocol.OpInputMove, []byte("[1,100,0,0]")}, fakeData{ann, protocol.OpInputMove, []byte("[2,100,0,0]")})
	annSnaps, bobSnaps := snapshotsTo(r.d, "s1"), snapshotsTo(r.d, "s2")
	if len(annSnaps) == 0 || len(bobSnaps) == 0 {
		t.Fatal("no snapshots")
	}
	a, b := annSnaps[len(annSnaps)-1], bobSnaps[len(bobSnaps)-1]
	if a[1] != 2 || b[1] != 0 {
		t.Fatalf("acks ann=%d bob=%d", a[1], b[1])
	}
	if a[2] != 2 || len(a) != 3+2*protocol.SnapshotEntryLen {
		t.Fatalf("snapshot = %v", a)
	}
	// Ann (slot 0) moved +X by two run steps from spawn -12.
	if a[4] != -12000+2*225 {
		t.Fatalf("ann x_mm = %d", a[4])
	}
}

func TestInputDroppedBeforeStartAndWhenMalformed(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	r.loop(fakeData{ann, protocol.OpInputMove, []byte("[1,100,0,0]")})
	if len(snapshotsTo(r.d, "s1")) != 0 {
		t.Fatal("snapshot before start")
	}
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	r.loop(fakeData{ann, protocol.OpInputMove, []byte("garbage")}, fakeData{ann, protocol.OpInputMove, []byte("[1,999,0,0]")})
	snaps := snapshotsTo(r.d, "s1")
	if last := snaps[len(snaps)-1]; last[1] != 0 || last[4] != -12000 {
		t.Fatalf("bad input applied: %v", last)
	}
}

// waitOutReconnect runs the loop until the reconnect window (R10) has expired.
func waitOutReconnect(r *room) {
	for i := 0; i <= rules.ReconnectTicks; i++ {
		r.loop()
	}
}

func TestLeaverRemovedFromSnapshotsAfterReconnectWindow(t *testing.T) {
	r := roomOf(t, 4) // Ann saboteur + 3 sailors, so one leaving does not end the match
	r.leave(bob)
	waitOutReconnect(r)
	snaps := snapshotsTo(r.d, "s1")
	last := snaps[len(snaps)-1]
	for i := 0; i < int(last[2]); i++ {
		if last[3+i*protocol.SnapshotEntryLen] == 1 {
			t.Fatalf("leaver (slot 1) still in snapshot %v", last)
		}
	}
	if r.d.last(protocol.OpGameOver) != nil {
		t.Fatal("match ended")
	}
}

func TestOnlySailorLeavingGivesSaboteursTheWin(t *testing.T) {
	r := startedRoom(t)
	r.leave(bob)
	waitOutReconnect(r)
	var over protocol.GameOver
	_ = json.Unmarshal(r.d.last(protocol.OpGameOver).data, &over)
	if over.Winner != "saboteurs" || over.Reason != "parity" {
		t.Fatalf("over = %+v", over)
	}
}

func TestDisconnectKeepsSlotForReconnectWindow(t *testing.T) {
	r := roomOf(t, 4)
	r.leave(bob)
	ls := r.lobby()
	if len(ls.Players) != 4 || ls.Players[1].Connected {
		t.Fatalf("slot not kept as disconnected: %+v", ls.Players)
	}
	for i := 0; i < rules.ReconnectTicks-2; i++ {
		r.loop()
	}
	// Still in the world: the others keep seeing the standing character.
	snaps := snapshotsTo(r.d, "s1")
	last := snaps[len(snaps)-1]
	found := false
	for i := 0; i < int(last[2]); i++ {
		found = found || last[3+i*protocol.SnapshotEntryLen] == 1
	}
	if !found {
		t.Fatalf("disconnected player vanished early: %v", last)
	}
	if r.d.last(protocol.OpGameOver) != nil || r.state.(*roomState).dead["u2"] {
		t.Fatal("disconnect eliminated the player inside the window")
	}
}

func TestReconnectInsideWindowCatchesUp(t *testing.T) {
	r := roomOf(t, 4)
	r.leave(bob)
	for i := 0; i < 100; i++ {
		r.loop()
	}
	bob2 := fakePresence{"u2", "s2b"}
	r.join(bob2, "")
	roleOf(t, r.d, "s2b")
	lastTaskState(t, r.d, "s2b")
	if ls := r.lobby(); !ls.Players[1].Connected {
		t.Fatalf("not connected after rejoin: %+v", ls.Players)
	}
	waitOutReconnect(r)
	if r.state.(*roomState).dead["u2"] || len(r.lobby().Players) != 4 {
		t.Fatal("rejoined player was still expired")
	}
}

func TestRejoinAfterDropKeepsSlotNames(t *testing.T) {
	r := roomOf(t, 4)
	r.leave(bob)
	waitOutReconnect(r) // Bob (slot 1) is dropped; Cid stays slot 2
	cid2 := fakePresence{cid.user, "s3b"}
	r.leave(cid)
	r.join(cid2, "")
	var gs protocol.GameStarted
	_ = json.Unmarshal(r.d.last(protocol.OpGameStarted).data, &gs)
	if len(gs.Players) != 4 || gs.Players[2].Name != "Cid" {
		t.Fatalf("slot list changed: %+v", gs.Players)
	}
}

func TestGameOverDropsDisconnectedPlayers(t *testing.T) {
	r := roomOf(t, 3) // Ann saboteur, Bob + Cid sailors
	r.leave(cid)
	endGame(nopLogger{}, r.d, r.state.(*roomState), rules.GameOver{Winner: "sailors", Reason: "test"})
	ls := r.lobby()
	if ls.Phase != "lobby" || len(ls.Players) != 2 {
		t.Fatalf("disconnected player kept in the lobby: %+v", ls)
	}
	if ok, reason := r.attempt(fakePresence{"u9", "s9"}, "Eve"); !ok {
		t.Fatalf("room not open after game over: %s", reason)
	}
}

// --- roles and visibility (M4) ---

func roleOf(t *testing.T, d *fakeDispatcher, session string) protocol.GameRole {
	t.Helper()
	var found []protocol.GameRole
	for _, s := range d.sent {
		if s.op != protocol.OpGameRole {
			continue
		}
		if len(s.to) != 1 {
			t.Fatalf("GAME_ROLE sent to %d presences", len(s.to))
		}
		if s.to[0].GetSessionId() == session {
			var r protocol.GameRole
			_ = json.Unmarshal(s.data, &r)
			found = append(found, r)
		}
	}
	if len(found) != 1 {
		t.Fatalf("session %s got %d roles", session, len(found))
	}
	return found[0]
}

func TestEachPlayerGetsOnlyTheirOwnRole(t *testing.T) {
	r := newRoom(t, 2)
	cid := fakePresence{"u3", "s3"}
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	r.join(cid, "Cid")
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	roles := map[string]protocol.GameRole{"s1": roleOf(t, r.d, "s1"), "s2": roleOf(t, r.d, "s2"), "s3": roleOf(t, r.d, "s3")}
	saboteurs := 0
	for _, role := range roles {
		if role.Role == "saboteur" {
			saboteurs++
		}
		if role.Teammates == nil || len(role.Teammates) != 0 {
			t.Fatalf("with 1 saboteur nobody has teammates: %+v", role)
		}
	}
	if saboteurs != 1 {
		t.Fatalf("roles = %+v", roles)
	}
}

// The anti-leak test: nothing a sailor receives may mention the saboteur's role.
func TestSailorPacketsNeverContainSaboteurRole(t *testing.T) {
	r := newRoom(t, 2)
	r.join(ann, "Ann")
	r.join(bob, "Bob")
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	sailor := "s1"
	if roleOf(t, r.d, "s1").Role == "saboteur" {
		sailor = "s2"
	}
	for i := 0; i < 5; i++ {
		r.loop()
	}
	for _, s := range r.d.sent {
		toSailor := s.to == nil
		for _, p := range s.to {
			toSailor = toSailor || p.GetSessionId() == sailor
		}
		if toSailor && bytes.Contains(s.data, []byte("saboteur")) {
			t.Fatalf("sailor received op %d containing a role: %s", s.op, s.data)
		}
	}
}

func TestForcedSaboteurOnlyInDevMode(t *testing.T) {
	for _, dev := range []bool{true, false} {
		r := newRoomWith(t, 2, dev)
		r.join(ann, "Ann")
		r.join(bob, "Bob")
		r.loop(fakeData{ann, protocol.OpGameStart, []byte(`{"saboteur":"u2"}`)})
		bobRole := roleOf(t, r.d, "s2").Role
		// intn always returns 0, so without forcing the pick is the first player (Ann).
		if want := map[bool]string{true: "saboteur", false: "sailor"}[dev]; bobRole != want {
			t.Fatalf("dev=%v: Bob is %s", dev, bobRole)
		}
	}
}

func TestSnapshotOnlyContainsVisiblePlayers(t *testing.T) {
	r := startedRoom(t)
	s := r.state.(*roomState)
	// Bob goes down to the hold: Ann must stop receiving his position.
	s.sim.Players[1].State = movement.State{X: 5, Z: 3, Level: "hold"}
	r.loop()
	annSnaps := snapshotsTo(r.d, "s1")
	last := annSnaps[len(annSnaps)-1]
	if last[2] != 1 || last[3] != 0 {
		t.Fatalf("Ann's snapshot = %v (should only contain herself)", last)
	}
	// Back next to Ann (inside the 2.5 m bubble): visible again.
	s.sim.Players[1].State = movement.State{X: -11, Z: -2.5, Level: "deck"}
	r.loop()
	annSnaps = snapshotsTo(r.d, "s1")
	if last = annSnaps[len(annSnaps)-1]; last[2] != 2 {
		t.Fatalf("Ann's snapshot = %v", last)
	}
}

func TestRejoinMidGameResendsStartAndRole(t *testing.T) {
	r := startedRoom(t)
	r.loop(fakeData{bob, protocol.OpInputMove, []byte("[40,0,0,0]")})
	bob2 := fakePresence{"u2", "s2b"}
	r.join(bob2, "Bob")
	roleOf(t, r.d, "s2b")
	if s := r.d.last(protocol.OpGameStarted); len(s.to) != 1 || s.to[0].GetSessionId() != "s2b" {
		t.Fatalf("GAME_STARTED not resent to the new session: %+v", s)
	}
	r.loop(fakeData{bob2, protocol.OpInputMove, []byte("[1,0,0,0]")})
	snaps := snapshotsTo(r.d, "s2b")
	if last := snaps[len(snaps)-1]; last[1] != 1 {
		t.Fatalf("new session's seq 1 not accepted: %v", last)
	}
}

// --- tasks and voyage (M5) ---
// In startedRoom Ann (u1) is the saboteur (intn returns 0) and Bob (u2) the only sailor,
// so each of Bob's completed tasks is 25 % of the voyage.

func placeAt(r *room, idx int, station string) {
	st := movement.ShipLayout.FindStation(station)
	if st == nil {
		r.t.Fatalf("no station %s", station)
	}
	r.state.(*roomState).sim.Players[idx].State = movement.State{X: st.Pos[0], Z: st.Pos[1], Level: st.Level}
}

func stationMsg(p fakePresence, op int64, station string) fakeData {
	return fakeData{p, op, []byte(`{"station":"` + station + `"}`)}
}

// doTask starts a step, waits waitTicks and completes it.
func doTask(r *room, p fakePresence, station string, waitTicks int) {
	r.loop(stationMsg(p, protocol.OpTaskStart, station))
	for i := 0; i < waitTicks; i++ {
		r.loop()
	}
	r.loop(stationMsg(p, protocol.OpTaskComplete, station))
}

func lastVoyage(t *testing.T, d *fakeDispatcher) int {
	t.Helper()
	s := d.last(protocol.OpStateVoyage)
	if s == nil || s.to != nil {
		t.Fatalf("STATE_VOYAGE missing or not broadcast: %+v", s)
	}
	var v protocol.Voyage
	_ = json.Unmarshal(s.data, &v)
	return v.Percent
}

func lastTaskState(t *testing.T, d *fakeDispatcher, session string) protocol.TaskState {
	t.Helper()
	for i := len(d.sent) - 1; i >= 0; i-- {
		s := d.sent[i]
		if s.op == protocol.OpTaskState {
			if len(s.to) != 1 {
				t.Fatalf("TASK_STATE must be private, sent to %d", len(s.to))
			}
			if s.to[0].GetSessionId() == session {
				var ts protocol.TaskState
				_ = json.Unmarshal(s.data, &ts)
				return ts
			}
		}
	}
	t.Fatalf("no TASK_STATE for %s", session)
	return protocol.TaskState{}
}

func TestStartSendsTaskListsAndEmptyVoyage(t *testing.T) {
	r := startedRoom(t)
	a, b := lastTaskState(t, r.d, "s1"), lastTaskState(t, r.d, "s2")
	ab, _ := json.Marshal(a)
	bb, _ := json.Marshal(b)
	if !bytes.Equal(ab, bb) {
		t.Fatalf("saboteur and sailor lists differ:\n%s\n%s", ab, bb)
	}
	if len(a.Tasks) != 4 || a.Tasks[2].ID != "T08" || len(a.Tasks[2].Steps) != 3 {
		t.Fatalf("tasks = %+v", a.Tasks)
	}
	if lastVoyage(t, r.d) != 0 {
		t.Fatal("voyage not 0")
	}
}

func TestSailorTaskMovesVoyageAndPlaysEffect(t *testing.T) {
	r := startedRoom(t)
	placeAt(r, 1, "furnace")
	doTask(r, bob, "furnace", 100)
	if v := lastVoyage(t, r.d); v != 25 {
		t.Fatalf("voyage = %d", v)
	}
	e := r.d.last(protocol.OpTaskEffect)
	if e == nil || e.to != nil || string(e.data) != `{"station":"furnace"}` {
		t.Fatalf("effect = %+v", e)
	}
	if ts := lastTaskState(t, r.d, "s2"); !ts.Tasks[1].Steps[0] || ts.Active != "" {
		t.Fatalf("task state = %+v", ts)
	}
}

func TestSaboteurFakeTaskDoesNothingPublic(t *testing.T) {
	r := startedRoom(t)
	placeAt(r, 0, "furnace")
	doTask(r, ann, "furnace", 100)
	if ts := lastTaskState(t, r.d, "s1"); !ts.Tasks[1].Steps[0] {
		t.Fatal("saboteur's private list should advance")
	}
	if r.d.last(protocol.OpTaskEffect) != nil {
		t.Fatal("saboteur fake task played an effect")
	}
	if lastVoyage(t, r.d) != 0 {
		t.Fatal("saboteur moved the voyage bar")
	}
}

func TestTaskTooFastOrTooFarIsRejected(t *testing.T) {
	r := startedRoom(t)
	placeAt(r, 1, "furnace")
	doTask(r, bob, "furnace", 5)
	if ts := lastTaskState(t, r.d, "s2"); ts.Tasks[1].Steps[0] {
		t.Fatal("too-fast completion accepted")
	}
	// Bob is far from the crow's nest: start is ignored, so complete fails.
	doTask(r, bob, "crows-nest", 120)
	if ts := lastTaskState(t, r.d, "s2"); ts.Tasks[0].Steps[0] {
		t.Fatal("too-far completion accepted")
	}
	if lastVoyage(t, r.d) != 0 {
		t.Fatal("voyage moved")
	}
}

func TestCarryingShellSlowsMovement(t *testing.T) {
	r := startedRoom(t)
	placeAt(r, 1, "ammo-store")
	doTask(r, bob, "ammo-store", 60)
	if ts := lastTaskState(t, r.d, "s2"); !ts.Carrying {
		t.Fatalf("not carrying: %+v", ts)
	}
	st := movement.ShipLayout.FindStation("ammo-store")
	r.loop(fakeData{bob, protocol.OpInputMove, []byte("[1,-100,0,0]")})
	s := r.state.(*roomState)
	moved := st.Pos[0] - s.sim.Players[1].State.X
	want := movement.SnapMm(225 * rules.CarrySpeedScale / 1000)
	if math.Abs(moved-want) > 0.002 {
		t.Fatalf("moved %.3f, want ~%.3f", moved, want)
	}
}

func TestAllSailorTasksWinAndReturnToLobby(t *testing.T) {
	r := startedRoom(t)
	steps := []struct {
		station string
		wait    int
	}{{"crows-nest", 120}, {"furnace", 100}, {"crate-a", 60}, {"crate-b", 60}, {"crate-c", 60}, {"ammo-store", 60}, {"bow-turret", 60}}
	for _, st := range steps {
		placeAt(r, 1, st.station)
		doTask(r, bob, st.station, st.wait)
	}
	g := r.d.last(protocol.OpGameOver)
	if g == nil || g.to != nil {
		t.Fatal("GAME_OVER not broadcast")
	}
	var over protocol.GameOver
	_ = json.Unmarshal(g.data, &over)
	if over.Winner != "sailors" || over.Reason != "voyage" || len(over.Roles) != 2 || over.Roles[0].Role != "saboteur" {
		t.Fatalf("game over = %+v", over)
	}
	if ls := r.lobby(); ls.Phase != "lobby" || len(ls.Players) != 2 {
		t.Fatalf("lobby after game = %+v", ls)
	}
	// The host can start the next match right away.
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	if r.lobby().Phase != "started" {
		t.Fatal("could not start a second match")
	}
}

// --- eliminations, meetings, votes (M6) ---

var (
	cid = fakePresence{"u3", "s3"}
	dan = fakePresence{"u4", "s4"}
)

// roomOf starts a dev room with n players (Ann, Bob, Cid, Dan); Ann is the saboteur.
func roomOf(t *testing.T, n int) *room {
	r := newRoom(t, 2)
	for i, p := range []fakePresence{ann, bob, cid, dan}[:n] {
		r.join(p, []string{"Ann", "Bob", "Cid", "Dan"}[i])
	}
	r.loop(fakeData{ann, protocol.OpGameStart, nil})
	return r
}

func setPos(r *room, slot int, x, z float64, level string) {
	s := r.state.(*roomState)
	for i := range s.sim.Players {
		if s.sim.Players[i].Slot == slot {
			s.sim.Players[i].State = movement.State{X: x, Z: z, Level: level}
		}
	}
}

func skipGrace(r *room) {
	s := r.state.(*roomState)
	for id := range s.nextKill {
		s.nextKill[id] = 0
	}
}

func target(p fakePresence, op int64, slot int) fakeData {
	return fakeData{p, op, []byte(fmt.Sprintf(`{"target":%d}`, slot))}
}

func lastMeeting(t *testing.T, d *fakeDispatcher) protocol.MeetingState {
	t.Helper()
	s := d.last(protocol.OpMeetingState)
	if s == nil || s.to != nil {
		t.Fatalf("MEETING_STATE missing or not broadcast")
	}
	var m protocol.MeetingState
	_ = json.Unmarshal(s.data, &m)
	return m
}

func TestKillRules(t *testing.T) {
	r := roomOf(t, 4)
	setPos(r, 0, 5, 3, "hold")
	setPos(r, 1, 6, 3, "hold")
	// Grace period at match start.
	r.loop(target(ann, protocol.OpKillRequest, 1))
	if r.state.(*roomState).dead["u2"] {
		t.Fatal("killed during the start grace")
	}
	skipGrace(r)
	// A sailor cannot eliminate.
	r.loop(target(bob, protocol.OpKillRequest, 0))
	if r.state.(*roomState).dead["u1"] {
		t.Fatal("sailor killed")
	}
	r.loop(target(ann, protocol.OpKillRequest, 1))
	s := r.state.(*roomState)
	if !s.dead["u2"] || len(s.bodies) != 1 || s.bodies[0].slot != 1 {
		t.Fatalf("kill failed: dead=%v bodies=%v", s.dead, s.bodies)
	}
	// Only Bob is told, privately.
	k := r.d.last(protocol.OpKillYou)
	if k == nil || len(k.to) != 1 || k.to[0].GetSessionId() != "s2" {
		t.Fatalf("KILL_YOU = %+v", k)
	}
	// Cooldown: Cid next to Ann survives a second request.
	setPos(r, 2, 4, 3, "hold")
	r.loop(target(ann, protocol.OpKillRequest, 2))
	if s.dead["u3"] {
		t.Fatal("killed during cooldown")
	}
	// The killer is held still for KillFreezeTicks inputs.
	x0 := s.sim.Players[0].State.X
	r.loop(fakeData{ann, protocol.OpInputMove, []byte("[1,100,0,0]")})
	if r.state.(*roomState).sim.Players[0].State.X != x0 {
		t.Fatal("killer moved during the freeze")
	}
}

func TestKillOutOfRangeRejected(t *testing.T) {
	r := roomOf(t, 3)
	skipGrace(r)
	setPos(r, 0, 5, 3, "hold")
	setPos(r, 1, 7, 3, "hold")
	r.loop(target(ann, protocol.OpKillRequest, 1))
	setPos(r, 1, 5, 3, "deck")
	r.loop(target(ann, protocol.OpKillRequest, 1))
	if r.state.(*roomState).dead["u2"] {
		t.Fatal("killed out of range / other level")
	}
}

func TestLastSailorKilledSaboteursWin(t *testing.T) {
	r := startedRoom(t)
	skipGrace(r)
	setPos(r, 0, 5, 3, "hold")
	setPos(r, 1, 6, 3, "hold")
	r.loop(target(ann, protocol.OpKillRequest, 1))
	var over protocol.GameOver
	_ = json.Unmarshal(r.d.last(protocol.OpGameOver).data, &over)
	if over.Winner != "saboteurs" || over.Reason != "parity" {
		t.Fatalf("over = %+v", over)
	}
}

func TestGhostsAndBodiesInSnapshots(t *testing.T) {
	r := roomOf(t, 4)
	skipGrace(r)
	setPos(r, 0, 5, 3, "hold")
	setPos(r, 1, 6, 3, "hold")
	setPos(r, 2, 7, 3, "hold") // Cid stands right there: sees the body
	setPos(r, 3, -20, 0, "deck")
	r.loop(target(ann, protocol.OpKillRequest, 1))
	r.loop()
	entries := func(session string) [][]int64 {
		snaps := snapshotsTo(r.d, session)
		last := snaps[len(snaps)-1]
		var out [][]int64
		for i := 0; i < int(last[2]); i++ {
			o := 3 + i*protocol.SnapshotEntryLen
			out = append(out, last[o:o+protocol.SnapshotEntryLen])
		}
		return out
	}
	// Cid (alive) sees Bob's body but never Bob's ghost.
	sawBody := false
	for _, e := range entries("s3") {
		if e[0] == 1 && e[5] == protocol.FlagGhost {
			t.Fatal("a living player received a ghost")
		}
		sawBody = sawBody || (e[0] == 1 && e[5] == protocol.FlagBody)
	}
	if !sawBody {
		t.Fatal("Cid does not see the body")
	}
	// Dan (far away on deck) gets neither.
	for _, e := range entries("s4") {
		if e[0] == 1 {
			t.Fatalf("Dan received slot 1: %v", e)
		}
	}
	// Bob (ghost) is flagged and sees everyone, including Dan far away.
	got := map[int64]bool{}
	for _, e := range entries("s2") {
		if e[0] == 1 && e[5] == protocol.FlagGhost {
			got[-1] = true
		}
		got[e[0]] = true
	}
	if !got[-1] || !got[3] {
		t.Fatalf("ghost view = %v", got)
	}
}

func TestReportVoteEjectAndRespawn(t *testing.T) {
	r := roomOf(t, 4)
	skipGrace(r)
	setPos(r, 0, 5, 3, "hold")
	setPos(r, 1, 6, 3, "hold")
	setPos(r, 2, 7, 3, "hold")
	r.loop(target(ann, protocol.OpKillRequest, 1))
	// A ghost cannot report; Cid can.
	r.loop(fakeData{bob, protocol.OpMeetingReport, []byte(`{"body":1}`)})
	if r.d.last(protocol.OpMeetingState) != nil {
		t.Fatal("ghost opened a meeting")
	}
	r.loop(fakeData{cid, protocol.OpMeetingReport, []byte(`{"body":1}`)})
	m := lastMeeting(t, r.d)
	if m.Phase != "summary" || m.Caller != 2 || m.Reason != "body" || m.Body != 1 || len(m.Dead) != 1 || m.Dead[0] != 1 {
		t.Fatalf("meeting = %+v", m)
	}
	// Tasks are frozen during the meeting and nobody moves.
	x0 := r.state.(*roomState).sim.Players[2].State.X
	r.loop(fakeData{cid, protocol.OpInputMove, []byte("[1,100,0,0]")})
	if r.state.(*roomState).sim.Players[2].State.X != x0 {
		t.Fatal("moved during the meeting")
	}
	for i := 0; i < rules.SummaryTicks; i++ {
		r.loop()
	}
	if lastMeeting(t, r.d).Phase != "voting" {
		t.Fatal("no voting phase")
	}
	r.loop(target(bob, protocol.OpVoteCast, 0)) // ghost vote ignored
	r.loop(target(cid, protocol.OpVoteCast, 0), target(dan, protocol.OpVoteCast, 0))
	if m = lastMeeting(t, r.d); len(m.Voted) != 2 || bytes.Contains(r.d.last(protocol.OpMeetingState).data, []byte(`"target"`)) {
		t.Fatalf("voted = %v", m.Voted)
	}
	r.loop(target(ann, protocol.OpVoteCast, 2)) // everyone alive voted: result now
	m = lastMeeting(t, r.d)
	if m.Phase != "result" || m.Result == nil || m.Result.Ejected != 0 || m.Result.Role != "saboteur" {
		t.Fatalf("result = %+v %+v", m, m.Result)
	}
	for i := 0; i < rules.ResultTicks; i++ {
		r.loop()
	}
	var over protocol.GameOver
	g := r.d.last(protocol.OpGameOver)
	if g == nil {
		t.Fatal("no game over after ejecting the saboteur")
	}
	_ = json.Unmarshal(g.data, &over)
	if over.Winner != "sailors" || over.Reason != "ejected" {
		t.Fatalf("over = %+v", over)
	}
}

func TestBellSkipVoteRespawns(t *testing.T) {
	r := roomOf(t, 3)
	st := movement.ShipLayout.FindStation("bell")
	setPos(r, 1, st.Pos[0], st.Pos[1], st.Level)
	setPos(r, 2, 5, 3, "hold")
	r.loop(fakeData{bob, protocol.OpMeetingBell, []byte("{}")})
	if m := lastMeeting(t, r.d); m.Reason != "bell" || m.Caller != 1 || m.Body != -1 {
		t.Fatalf("meeting = %+v", m)
	}
	for i := 0; i < rules.SummaryTicks; i++ {
		r.loop()
	}
	r.loop(target(ann, protocol.OpVoteCast, -1), target(bob, protocol.OpVoteCast, -1), target(cid, protocol.OpVoteCast, 0))
	if m := lastMeeting(t, r.d); m.Result == nil || m.Result.Ejected != -1 || m.Result.Skip != 2 || m.Result.Role != "" {
		t.Fatalf("result = %+v", m.Result)
	}
	for i := 0; i < rules.ResultTicks; i++ {
		r.loop()
	}
	if m := lastMeeting(t, r.d); m.Phase != "ended" {
		t.Fatalf("phase %s", m.Phase)
	}
	s := r.state.(*roomState)
	sp := movement.ShipLayout.Spawns[2]
	if s.sim.Players[2].State != (movement.State{X: sp[0], Z: sp[1], Level: "deck"}) {
		t.Fatalf("Cid not respawned: %+v", s.sim.Players[2].State)
	}
	// One bell per player per match.
	setPos(r, 1, st.Pos[0], st.Pos[1], st.Level)
	r.loop(fakeData{bob, protocol.OpMeetingBell, []byte("{}")})
	if s.meeting != nil {
		t.Fatal("second bell accepted")
	}
}

// --- sabotages (M7) ---

func sabotageMsg(p fakePresence, kind string) fakeData {
	return fakeData{p, protocol.OpSabotageStart, []byte(`{"kind":"` + kind + `"}`)}
}

func valveMsg(p fakePresence, station string, hold bool) fakeData {
	return fakeData{p, protocol.OpSabotageHold, []byte(fmt.Sprintf(`{"station":%q,"hold":%v}`, station, hold))}
}

func lastSabotage(t *testing.T, d *fakeDispatcher) protocol.SabotageState {
	t.Helper()
	s := d.last(protocol.OpStateSabotage)
	if s == nil || s.to != nil {
		t.Fatal("STATE_SABOTAGE missing or not broadcast")
	}
	var st protocol.SabotageState
	_ = json.Unmarshal(s.data, &st)
	return st
}

func skipSabotageGrace(r *room) {
	r.state.(*roomState).sabotage.NextTick = 0
}

func atStation(r *room, slot int, station string) {
	st := movement.ShipLayout.FindStation(station)
	setPos(r, slot, st.Pos[0], st.Pos[1], st.Level)
}

func TestPowerCutLimitsSailorVisionAndBreakersFixIt(t *testing.T) {
	r := roomOf(t, 3)
	r.loop(sabotageMsg(ann, "S03"))
	if r.d.last(protocol.OpStateSabotage) != nil {
		t.Fatal("sabotage during the start grace")
	}
	r.loop(sabotageMsg(bob, "S03"))
	skipSabotageGrace(r)
	r.loop(sabotageMsg(bob, "S03")) // sailors cannot
	if r.d.last(protocol.OpStateSabotage) != nil {
		t.Fatal("sailor sabotaged")
	}
	// Bob looks at Cid 5 m ahead in the hold; Ann looks at Cid from 5 m too.
	setPos(r, 1, 0, 3, "hold")
	setPos(r, 2, 5, 3, "hold")
	setPos(r, 0, 10, 3, "hold")
	r.state.(*roomState).sim.Players[0].Look = math.Pi
	r.loop(sabotageMsg(ann, "S03"))
	if !lastSabotage(t, r.d).PowerCut {
		t.Fatal("power cut not active")
	}
	r.loop()
	has := func(session string, slot int64) bool {
		snaps := snapshotsTo(r.d, session)
		last := snaps[len(snaps)-1]
		for i := 0; i < int(last[2]); i++ {
			if last[3+i*protocol.SnapshotEntryLen] == slot {
				return true
			}
		}
		return false
	}
	if has("s2", 2) {
		t.Fatal("sailor sees 5 m in the dark")
	}
	if !has("s1", 2) {
		t.Fatal("saboteur should see 5 m in the dark (7 m)")
	}
	// Fix at the breakers.
	atStation(r, 1, "breakers")
	r.loop(stationMsg(bob, protocol.OpSabotageFix, "breakers"))
	if lastSabotage(t, r.d).PowerCut {
		t.Fatal("breakers did not fix the power cut")
	}
}

func TestBoilerFixedByTwoHolders(t *testing.T) {
	r := roomOf(t, 3)
	skipSabotageGrace(r)
	r.loop(sabotageMsg(ann, "S01"))
	st := lastSabotage(t, r.d)
	if st.Boiler == nil || st.Boiler.EndsInMs != 45000 {
		t.Fatalf("boiler = %+v", st.Boiler)
	}
	// The bell is blocked during a critical sabotage.
	atStation(r, 2, "bell")
	r.loop(fakeData{cid, protocol.OpMeetingBell, []byte("{}")})
	if r.state.(*roomState).meeting != nil {
		t.Fatal("bell rang during the boiler")
	}
	// Too far: ignored.
	r.loop(valveMsg(bob, "valve-a", true))
	if len(lastSabotage(t, r.d).Boiler.Held) != 0 {
		t.Fatal("held from afar")
	}
	atStation(r, 1, "valve-a")
	atStation(r, 2, "valve-b")
	r.loop(valveMsg(bob, "valve-a", true), valveMsg(cid, "valve-b", true))
	if h := lastSabotage(t, r.d).Boiler.Held; len(h) != 2 {
		t.Fatalf("held = %v", h)
	}
	for i := 0; i < rules.ValveHoldTicks; i++ {
		r.loop()
	}
	if lastSabotage(t, r.d).Boiler != nil {
		t.Fatal("boiler not fixed")
	}
	if r.d.last(protocol.OpGameOver) != nil {
		t.Fatal("game ended")
	}
}

func TestWalkingAwayReleasesValveAndBoilerExplodes(t *testing.T) {
	r := roomOf(t, 3)
	skipSabotageGrace(r)
	r.loop(sabotageMsg(ann, "S01"))
	atStation(r, 1, "valve-a")
	r.loop(valveMsg(bob, "valve-a", true))
	setPos(r, 1, 5, 3, "hold")
	r.loop()
	if h := lastSabotage(t, r.d).Boiler.Held; len(h) != 0 {
		t.Fatalf("still held after walking away: %v", h)
	}
	for i := 0; i < rules.BoilerTicks; i++ {
		r.loop()
	}
	var over protocol.GameOver
	g := r.d.last(protocol.OpGameOver)
	if g == nil {
		t.Fatal("boiler did not explode")
	}
	_ = json.Unmarshal(g.data, &over)
	if over.Winner != "saboteurs" || over.Reason != "boiler" {
		t.Fatalf("over = %+v", over)
	}
}

func TestMeetingStopsSabotages(t *testing.T) {
	r := roomOf(t, 4)
	skipSabotageGrace(r)
	skipGrace(r)
	r.loop(sabotageMsg(ann, "S03"))
	setPos(r, 0, 5, 3, "hold")
	setPos(r, 1, 6, 3, "hold")
	setPos(r, 2, 7, 3, "hold")
	r.loop(target(ann, protocol.OpKillRequest, 1))
	r.loop(fakeData{cid, protocol.OpMeetingReport, []byte(`{"body":1}`)})
	if lastSabotage(t, r.d).PowerCut {
		t.Fatal("power cut survived the meeting")
	}
}
