// Package protocol defines opcodes, RPC ids and payloads shared with the client.
// Mirror: client/src/shared/protocol.ts. Change both in the same commit.
package protocol

import (
	"encoding/json"
	"strconv"
)

// Match opcodes. Server→client unless noted.
const (
	OpInputMove     int64 = 1   // client→server: [seq, ix, iz, look_crad], ix/iz in -100..100
	OpTaskStart     int64 = 10  // client→server: {"station"} opens a task mini-game
	OpTaskCancel    int64 = 11  // client→server: {} closes it without progress
	OpTaskComplete  int64 = 12  // client→server: {"station"} finishes the open step
	OpKillRequest   int64 = 20  // client→server: {"target": slot} saboteur eliminates a player
	OpMeetingReport int64 = 30  // client→server: {"body": slot} report a body
	OpMeetingBell   int64 = 31  // client→server: {} ring the alarm bell
	OpVoteCast      int64 = 40  // client→server: {"target": slot | -1 for skip}
	OpSabotageStart int64 = 50  // client→server: {"kind": "S01" | "S03"} (saboteurs)
	OpSabotageFix   int64 = 51  // client→server: {"station"} finished a fix mini-game (breakers)
	OpSabotageHold  int64 = 52  // client→server: {"station", "hold": bool} grab or let go of a valve
	OpStateLobby    int64 = 100 // full lobby snapshot, to everyone
	OpStateSnapshot int64 = 101 // per recipient: [tick, ackSeq, n, (slot, x_mm, z_mm, level, heading_crad, flags)*n]
	OpStateVoyage   int64 = 102 // to everyone: {"percent"}
	OpStateSabotage int64 = 103 // to everyone: active sabotages
	OpTaskState     int64 = 110 // private: this player's task list
	OpTaskEffect    int64 = 111 // to everyone: {"station"} a visual task was completed by a sailor
	OpKillYou       int64 = 120 // private, to the victim only: {} you were eliminated
	OpMeetingState  int64 = 130 // to everyone: meeting phase, timer, votes cast, result
	OpGameStart     int64 = 200 // client→server: host asks to start; optional {"saboteur": userId} in dev mode
	OpGameStarted   int64 = 201 // the room left the lobby phase; {"players": [...]} in slot order
	OpGameRole      int64 = 202 // private: this player's own role (+ saboteur teammates)
	OpGameOver      int64 = 203 // to everyone: winner, reason and every role
	OpGameError     int64 = 299 // a request was rejected; sent to the requester only
)

// RPC ids.
const (
	RPCCreateRoom = "create_room"
	RPCFindRoom   = "find_room"
)

// JoinMetaName is the match join metadata key holding the display name.
const JoinMetaName = "name"

// GAME_ERROR codes.
const (
	ErrCodeNotHost          = "not_host"
	ErrCodeNotEnoughPlayers = "not_enough_players"
	ErrCodeAlreadyStarted   = "already_started"
)

// LobbyPlayer is a public room member entry.
type LobbyPlayer struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	// Connected is false while a player is inside the reconnect window (R10).
	Connected bool `json:"connected"`
}

// LobbyState is the STATE_LOBBY payload.
type LobbyState struct {
	Code       string        `json:"code"`
	Phase      string        `json:"phase"`
	HostID     string        `json:"hostId"`
	MinPlayers int           `json:"minPlayers"`
	MaxPlayers int           `json:"maxPlayers"`
	Players    []LobbyPlayer `json:"players"`
}

// GameStarted is the GAME_STARTED payload: players in slot order.
type GameStarted struct {
	Players []LobbyPlayer `json:"players"`
}

// SnapshotEntryLen is the number of ints per entry in STATE_SNAPSHOT.
const SnapshotEntryLen = 6

// Snapshot entry flags (bit set).
const (
	FlagGhost = 1 // an eliminated player (only ever sent to ghosts)
	FlagBody  = 2 // a body lying where the player fell (R4)
)

// EncodeSnapshot builds a STATE_SNAPSHOT payload as a flat JSON int array.
func EncodeSnapshot(tick, ackSeq int64, entries []int64) []byte {
	b := make([]byte, 0, 16+len(entries)*8)
	b = append(b, '[')
	b = strconv.AppendInt(b, tick, 10)
	b = append(b, ',')
	b = strconv.AppendInt(b, ackSeq, 10)
	b = append(b, ',')
	b = strconv.AppendInt(b, int64(len(entries)/SnapshotEntryLen), 10)
	for _, v := range entries {
		b = append(b, ',')
		b = strconv.AppendInt(b, v, 10)
	}
	return append(b, ']')
}

// InputMove is a decoded INPUT_MOVE.
type InputMove struct {
	Seq    int64
	IX, IZ int
	// Look is the camera yaw in centiradians.
	Look int
}

// DecodeInputMove parses an INPUT_MOVE payload [seq, ix, iz, look_crad].
func DecodeInputMove(data []byte) (InputMove, bool) {
	var v []int64
	if err := json.Unmarshal(data, &v); err != nil || len(v) != 4 {
		return InputMove{}, false
	}
	return InputMove{Seq: v[0], IX: int(v[1]), IZ: int(v[2]), Look: int(v[3])}, true
}

// GameStartRequest is the optional GAME_START payload (honoured in dev mode only).
type GameStartRequest struct {
	Saboteur string `json:"saboteur"`
}

// GameRole is the private GAME_ROLE payload. Teammates is always a list (empty for
// sailors) so a sailor's packet has the same shape as a saboteur's.
type GameRole struct {
	Role      string   `json:"role"`
	Teammates []string `json:"teammates"`
}

// StationRequest is the TASK_START / TASK_COMPLETE payload.
type StationRequest struct {
	Station string `json:"station"`
}

// TaskStateEntry is one task in TASK_STATE.
type TaskStateEntry struct {
	ID    string `json:"id"`
	Steps []bool `json:"steps"`
}

// TaskState is the private TASK_STATE payload. Identical shape for both roles (R8).
type TaskState struct {
	Tasks    []TaskStateEntry `json:"tasks"`
	Active   string           `json:"active"`
	Carrying bool             `json:"carrying"`
}

// Voyage is the STATE_VOYAGE payload.
type Voyage struct {
	Percent int `json:"percent"`
}

// TaskEffect is the TASK_EFFECT payload.
type TaskEffect struct {
	Station string `json:"station"`
}

// RoleReveal is one entry of GAME_OVER.roles.
type RoleReveal struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role string `json:"role"`
}

// GameOver is the GAME_OVER payload.
type GameOver struct {
	Winner string       `json:"winner"`
	Reason string       `json:"reason"`
	Roles  []RoleReveal `json:"roles"`
}

// GameError is the GAME_ERROR payload.
type GameError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

// CreateRoomResponse is returned by the create_room RPC.
type CreateRoomResponse struct {
	MatchID string `json:"matchId"`
	Code    string `json:"code"`
}

// FindRoomRequest is the find_room RPC input.
type FindRoomRequest struct {
	Code string `json:"code"`
}

// FindRoomResponse is returned by the find_room RPC.
type FindRoomResponse struct {
	MatchID string `json:"matchId"`
}

// TargetRequest is the KILL_REQUEST and VOTE_CAST payload.
type TargetRequest struct {
	Target *int `json:"target"`
}

// ReportRequest is the MEETING_REPORT payload.
type ReportRequest struct {
	Body *int `json:"body"`
}

// VoteCount is one row of a meeting result.
type VoteCount struct {
	Slot  int `json:"slot"`
	Votes int `json:"votes"`
}

// MeetingResult is filled in the result phase. Role is the ejected player's role (R9: on).
type MeetingResult struct {
	Ejected int         `json:"ejected"`
	Role    string      `json:"role,omitempty"`
	Counts  []VoteCount `json:"counts"`
	Skip    int         `json:"skip"`
}

// MeetingState is the MEETING_STATE payload. Phase "ended" means the voyage resumes.
// Votes stay anonymous: only who has voted is listed, never for whom.
type MeetingState struct {
	Phase    string         `json:"phase"`
	EndsInMs int64          `json:"endsInMs"`
	Caller   int            `json:"caller"`
	Reason   string         `json:"reason"`
	Body     int            `json:"body"`
	Dead     []int          `json:"dead"`
	Voted    []int          `json:"voted"`
	Result   *MeetingResult `json:"result,omitempty"`
}

// SabotageRequest is the SABOTAGE_START payload.
type SabotageRequest struct {
	Kind string `json:"kind"`
}

// ValveRequest is the SABOTAGE_HOLD payload.
type ValveRequest struct {
	Station string `json:"station"`
	Hold    bool   `json:"hold"`
}

// BoilerState is the running S01 countdown and which valves are held.
type BoilerState struct {
	EndsInMs int64    `json:"endsInMs"`
	Held     []string `json:"held"`
}

// SabotageState is the STATE_SABOTAGE payload. Boiler is null when not active.
type SabotageState struct {
	PowerCut bool         `json:"powerCut"`
	Boiler   *BoilerState `json:"boiler"`
}
