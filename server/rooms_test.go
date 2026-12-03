package main

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/heroiclabs/nakama-common/api"
	"github.com/heroiclabs/nakama-common/runtime"

	"steelmutiny/server/match"
)

type fakeNK struct {
	runtime.NakamaModule
	created []map[string]interface{}
	live    map[string]bool
	failNew bool
}

func (f *fakeNK) MatchCreate(_ context.Context, module string, params map[string]interface{}) (string, error) {
	if f.failNew || module != match.ModuleName {
		return "", errors.New("boom")
	}
	f.created = append(f.created, params)
	id := "match-" + params[match.ParamCode].(string)
	f.live[id] = true
	return id, nil
}

func (f *fakeNK) MatchGet(_ context.Context, id string) (*api.Match, error) {
	if !f.live[id] {
		return nil, nil
	}
	return &api.Match{MatchId: id}, nil
}

type nopLogger struct{}

func (nopLogger) Debug(string, ...interface{})                       {}
func (nopLogger) Info(string, ...interface{})                        {}
func (nopLogger) Warn(string, ...interface{})                        {}
func (nopLogger) Error(string, ...interface{})                       {}
func (l nopLogger) WithField(string, interface{}) runtime.Logger     { return l }
func (l nopLogger) WithFields(map[string]interface{}) runtime.Logger { return l }
func (nopLogger) Fields() map[string]interface{}                     { return nil }

func userCtx(env map[string]string) context.Context {
	ctx := context.WithValue(context.Background(), runtime.RUNTIME_CTX_USER_ID, "u1") //nolint:staticcheck
	return context.WithValue(ctx, runtime.RUNTIME_CTX_ENV, env)                       //nolint:staticcheck
}

func errCode(t *testing.T, err error) int {
	t.Helper()
	var re *runtime.Error
	if !errors.As(err, &re) {
		t.Fatalf("err = %v, want *runtime.Error", err)
	}
	return re.Code
}

// seq returns a deterministic intn that walks through the given indexes.
func seq(idx ...int) func(int) int {
	i := 0
	return func(int) int { v := idx[i%len(idx)]; i++; return v }
}

func TestCreateThenFindRoom(t *testing.T) {
	reg := match.NewRegistry()
	nk := &fakeNK{live: map[string]bool{}}
	out, err := createRoomRPC(reg, seq(0))(userCtx(map[string]string{"STEELMUTINY_DEV_MODE": "true"}), nopLogger{}, nil, nk, "")
	if err != nil {
		t.Fatal(err)
	}
	var created struct{ MatchID, Code string }
	_ = json.Unmarshal([]byte(out), &created)
	if created.Code != "AAAAAA" || created.MatchID != "match-AAAAAA" {
		t.Fatalf("created = %+v", created)
	}
	if nk.created[0][match.ParamMinPlayers] != 2 {
		t.Fatalf("dev mode min players = %v", nk.created[0][match.ParamMinPlayers])
	}
	out, err = findRoomRPC(reg)(userCtx(nil), nopLogger{}, nil, nk, `{"code":"aaa-aaa"}`)
	if err != nil || out != `{"matchId":"match-AAAAAA"}` {
		t.Fatalf("find = %s, %v", out, err)
	}
}

func TestCreateRoomProdMinPlayersAndCollisionRetry(t *testing.T) {
	reg := match.NewRegistry()
	reg.Put("AAAAAA", "taken")
	nk := &fakeNK{live: map[string]bool{}}
	out, err := createRoomRPC(reg, seq(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1))(userCtx(nil), nopLogger{}, nil, nk, "")
	if err != nil {
		t.Fatal(err)
	}
	if out != `{"matchId":"match-BBBBBB","code":"BBBBBB"}` {
		t.Fatalf("out = %s", out)
	}
	if nk.created[0][match.ParamMinPlayers] != 6 {
		t.Fatal("prod min players should be 6")
	}
}

func TestCreateRoomFailureReleasesCode(t *testing.T) {
	reg := match.NewRegistry()
	_, err := createRoomRPC(reg, seq(0))(userCtx(nil), nopLogger{}, nil, &fakeNK{failNew: true}, "")
	if errCode(t, err) != codeInternal {
		t.Fatal("want internal")
	}
	if !reg.Reserve("AAAAAA") {
		t.Fatal("code still reserved after failure")
	}
}

func TestRoomRPCsRequireSession(t *testing.T) {
	nk := &fakeNK{live: map[string]bool{}}
	if _, err := createRoomRPC(match.NewRegistry(), seq(0))(context.Background(), nopLogger{}, nil, nk, ""); errCode(t, err) != codeUnauthenticated {
		t.Fatal("create without session")
	}
	if _, err := findRoomRPC(match.NewRegistry())(context.Background(), nopLogger{}, nil, nk, `{"code":"AAAAAA"}`); errCode(t, err) != codeUnauthenticated {
		t.Fatal("find without session")
	}
}

func TestFindRoomErrors(t *testing.T) {
	reg := match.NewRegistry()
	reg.Put("BBBBBB", "dead")
	nk := &fakeNK{live: map[string]bool{}}
	find := findRoomRPC(reg)
	for payload, want := range map[string]int{
		`not json`:          codeInvalidArgument,
		`{"code":"AB"}`:     codeInvalidArgument,
		`{"code":"CCCCCC"}`: codeNotFound,
		`{"code":"BBBBBB"}`: codeNotFound,
	} {
		_, err := find(userCtx(nil), nopLogger{}, nil, nk, payload)
		if got := errCode(t, err); got != want {
			t.Errorf("%s: code %d want %d", payload, got, want)
		}
	}
	if _, ok := reg.Get("BBBBBB"); ok {
		t.Fatal("dead room not removed from registry")
	}
}
