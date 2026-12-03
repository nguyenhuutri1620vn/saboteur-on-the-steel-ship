package protocol

import (
	"os"
	"regexp"
	"strconv"
	"testing"
)

// TestClientParity checks client/src/shared/protocol.ts declares the same opcodes and RPC ids.
func TestClientParity(t *testing.T) {
	src, err := os.ReadFile("../../client/src/shared/protocol.ts")
	if err != nil {
		t.Skipf("client protocol not available: %v", err)
	}
	block := regexp.MustCompile(`(?s)export const OpCode = \{(.*?)\}`).FindSubmatch(src)
	if block == nil {
		t.Fatal("OpCode block not found in protocol.ts")
	}
	got := map[string]int64{}
	for _, m := range regexp.MustCompile(`([A-Z_]+):\s*(\d+)`).FindAllSubmatch(block[1], -1) {
		v, _ := strconv.ParseInt(string(m[2]), 10, 64)
		got[string(m[1])] = v
	}
	want := map[string]int64{
		"INPUT_MOVE":     OpInputMove,
		"TASK_START":     OpTaskStart,
		"TASK_CANCEL":    OpTaskCancel,
		"TASK_COMPLETE":  OpTaskComplete,
		"KILL_REQUEST":   OpKillRequest,
		"KILL_YOU":       OpKillYou,
		"MEETING_REPORT": OpMeetingReport,
		"MEETING_BELL":   OpMeetingBell,
		"MEETING_STATE":  OpMeetingState,
		"VOTE_CAST":      OpVoteCast,
		"SABOTAGE_START": OpSabotageStart,
		"SABOTAGE_FIX":   OpSabotageFix,
		"SABOTAGE_HOLD":  OpSabotageHold,
		"STATE_SABOTAGE": OpStateSabotage,
		"STATE_VOYAGE":   OpStateVoyage,
		"TASK_STATE":     OpTaskState,
		"TASK_EFFECT":    OpTaskEffect,
		"GAME_OVER":      OpGameOver,
		"STATE_SNAPSHOT": OpStateSnapshot,
		"STATE_LOBBY":    OpStateLobby,
		"GAME_START":     OpGameStart,
		"GAME_STARTED":   OpGameStarted,
		"GAME_ROLE":      OpGameRole,
		"GAME_ERROR":     OpGameError,
	}
	if len(got) != len(want) {
		t.Errorf("client has %d opcodes, server %d: %v", len(got), len(want), got)
	}
	for k, v := range want {
		if got[k] != v {
			t.Errorf("opcode %s: client %d, server %d", k, got[k], v)
		}
	}
	for _, id := range []string{RPCCreateRoom, RPCFindRoom} {
		if !regexp.MustCompile(`"` + id + `"`).Match(src) {
			t.Errorf("RPC id %q missing from protocol.ts", id)
		}
	}
}

func TestEncodeSnapshot(t *testing.T) {
	got := string(EncodeSnapshot(7, 3, []int64{0, -12000, 2500, 0, 157, 0, 1, 5, 6, 1, -314, 2}))
	if got != "[7,3,2,0,-12000,2500,0,157,0,1,5,6,1,-314,2]" {
		t.Fatalf("got %s", got)
	}
}

func TestDecodeInputMove(t *testing.T) {
	if in, ok := DecodeInputMove([]byte("[12,-100,55,-157]")); !ok || in != (InputMove{12, -100, 55, -157}) {
		t.Fatalf("got %+v %v", in, ok)
	}
	for _, bad := range []string{"", "{}", "[1,2,3]", "[1,2,3,4,5]", "[1.5,2,3,4]", `["a",1,2,3]`} {
		if _, ok := DecodeInputMove([]byte(bad)); ok {
			t.Errorf("accepted %q", bad)
		}
	}
}
