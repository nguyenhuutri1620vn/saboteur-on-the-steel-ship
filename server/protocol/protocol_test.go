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
		"STATE_LOBBY":  OpStateLobby,
		"GAME_START":   OpGameStart,
		"GAME_STARTED": OpGameStarted,
		"GAME_ERROR":   OpGameError,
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
