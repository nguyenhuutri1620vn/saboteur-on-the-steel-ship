// Package protocol defines opcodes, RPC ids and payloads shared with the client.
// Mirror: client/src/shared/protocol.ts. Change both in the same commit.
package protocol

// Match opcodes. Server→client unless noted.
const (
	OpStateLobby  int64 = 100 // full lobby snapshot, to everyone
	OpGameStart   int64 = 200 // client→server: host asks to start; empty payload
	OpGameStarted int64 = 201 // the room left the lobby phase
	OpGameError   int64 = 299 // a request was rejected; sent to the requester only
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
