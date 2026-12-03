// Package match is the Nakama authoritative match handler for one room. It keeps
// Nakama-specific plumbing here and delegates game rules to package rules.
package match

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"

	"github.com/heroiclabs/nakama-common/runtime"

	"steelmutiny/server/movement"
	"steelmutiny/server/protocol"
	"steelmutiny/server/rules"
)

const (
	// ModuleName is the name the room handler is registered under.
	ModuleName = "steelmutiny_room"
	// TickRate is the server tick in Hz (CLAUDE.md netcode rules).
	TickRate = 20
	// EmptyRoomTimeoutTicks ends a room after 60 s with nobody in it.
	EmptyRoomTimeoutTicks = 60 * TickRate

	ParamCode       = "code"
	ParamMinPlayers = "minPlayers"
)

// roomState is the per-match state Nakama passes between callbacks.
type roomState struct {
	matchID      string
	lobby        rules.Lobby
	presences    map[string]runtime.Presence // by session id
	pendingNames map[string]string           // session id → name from join metadata
	emptyTicks   int
	sim          rules.Sim // valid once lobby.Phase == PhaseStarted
}

func (s *roomState) started() bool { return s.lobby.Phase == rules.PhaseStarted }

type handler struct {
	registry *Registry
}

// NewHandler returns the factory registered with initializer.RegisterMatch.
func NewHandler(reg *Registry) func(context.Context, runtime.Logger, *sql.DB, runtime.NakamaModule) (runtime.Match, error) {
	return func(context.Context, runtime.Logger, *sql.DB, runtime.NakamaModule) (runtime.Match, error) {
		return &handler{registry: reg}, nil
	}
}

func intParam(v interface{}) (int, bool) {
	switch n := v.(type) {
	case int:
		return n, true
	case int64:
		return int(n), true
	case float64:
		return int(n), true
	}
	return 0, false
}

func label(l rules.Lobby) string {
	b, _ := json.Marshal(map[string]interface{}{"code": l.Code, "open": l.Phase == rules.PhaseLobby})
	return string(b)
}

func (h *handler) MatchInit(ctx context.Context, logger runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, params map[string]interface{}) (interface{}, int, string) {
	code, _ := params[ParamCode].(string)
	minPlayers, ok := intParam(params[ParamMinPlayers])
	if !ok || minPlayers < 1 {
		minPlayers = rules.MinPlayersProd
	}
	matchID, _ := ctx.Value(runtime.RUNTIME_CTX_MATCH_ID).(string)
	s := &roomState{
		matchID:      matchID,
		lobby:        rules.NewLobby(code, minPlayers),
		presences:    map[string]runtime.Presence{},
		pendingNames: map[string]string{},
	}
	logger.Info("room %s created (min players %d)", code, minPlayers)
	return s, TickRate, label(s.lobby)
}

func (h *handler) MatchJoinAttempt(_ context.Context, logger runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, _ runtime.MatchDispatcher, _ int64, state interface{}, presence runtime.Presence, metadata map[string]string) (interface{}, bool, string) {
	s := state.(*roomState)
	if err := rules.CanJoin(s.lobby, presence.GetUserId()); err != nil {
		return s, false, rejectReason(err)
	}
	name := metadata[protocol.JoinMetaName]
	if _, err := rules.SanitizeName(name); err != nil && !isMember(s.lobby, presence.GetUserId()) {
		logger.Debug("join rejected: invalid name from %s", presence.GetUserId())
		return s, false, "Please enter a name"
	}
	s.pendingNames[presence.GetSessionId()] = name
	return s, true, ""
}

func rejectReason(err error) string {
	switch {
	case errors.Is(err, rules.ErrRoomFull):
		return "Room is full"
	case errors.Is(err, rules.ErrAlreadyStarted):
		return "Game already started"
	}
	return "Cannot join this room"
}

func isMember(l rules.Lobby, userID string) bool {
	for _, p := range l.Players {
		if p.UserID == userID {
			return true
		}
	}
	return false
}

func (h *handler) MatchJoin(_ context.Context, logger runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, dispatcher runtime.MatchDispatcher, _ int64, state interface{}, presences []runtime.Presence) interface{} {
	s := state.(*roomState)
	for _, p := range presences {
		sid := p.GetSessionId()
		name := s.pendingNames[sid]
		delete(s.pendingNames, sid)
		next, replaced, err := rules.Join(s.lobby, p.GetUserId(), sid, name)
		if err != nil {
			// Lost a race (e.g. the room filled between attempt and join).
			logger.Warn("join of %s failed after attempt: %v", p.GetUserId(), err)
			_ = dispatcher.MatchKick([]runtime.Presence{p})
			continue
		}
		s.lobby = next
		s.presences[sid] = p
		if old, ok := s.presences[replaced]; ok && replaced != "" {
			delete(s.presences, replaced)
			_ = dispatcher.MatchKick([]runtime.Presence{old})
		}
	}
	broadcastLobby(logger, dispatcher, s)
	return s
}

func (h *handler) MatchLeave(_ context.Context, logger runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, dispatcher runtime.MatchDispatcher, _ int64, state interface{}, presences []runtime.Presence) interface{} {
	s := state.(*roomState)
	changed := false
	for _, p := range presences {
		sid := p.GetSessionId()
		delete(s.presences, sid)
		delete(s.pendingNames, sid)
		var removed bool
		s.lobby, removed = rules.Leave(s.lobby, p.GetUserId(), sid)
		if removed && s.started() {
			s.sim = rules.RemovePlayer(s.sim, p.GetUserId())
		}
		changed = changed || removed
	}
	if changed {
		broadcastLobby(logger, dispatcher, s)
	}
	return s
}

func (h *handler) MatchLoop(ctx context.Context, logger runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, dispatcher runtime.MatchDispatcher, _ int64, state interface{}, messages []runtime.MatchData) interface{} {
	s := state.(*roomState)
	s.rememberMatchID(ctx)
	if s.started() {
		s.sim = rules.AdvanceTick(s.sim)
	}
	for _, m := range messages {
		h.handleMessage(logger, dispatcher, s, m)
	}
	if s.started() {
		sendSnapshots(logger, dispatcher, s)
	}
	if len(s.lobby.Players) == 0 {
		s.emptyTicks++
		if s.emptyTicks >= EmptyRoomTimeoutTicks {
			logger.Info("room %s empty, closing", s.lobby.Code)
			h.registry.Remove(s.lobby.Code, s.matchID)
			return nil
		}
	} else {
		s.emptyTicks = 0
	}
	return s
}

func (h *handler) handleMessage(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, m runtime.MatchData) {
	sender, ok := s.presences[m.GetSessionId()]
	if !ok {
		logger.Debug("dropping opcode %d from non-member session %s", m.GetOpCode(), m.GetSessionId())
		return
	}
	switch m.GetOpCode() {
	case protocol.OpGameStart:
		next, err := rules.Start(s.lobby, sender.GetUserId())
		if err != nil {
			logger.Debug("start rejected for %s: %v", sender.GetUserId(), err)
			sendError(logger, dispatcher, sender, err)
			return
		}
		s.lobby = next
		s.sim = rules.NewSim(s.lobby, movement.ShipLayout)
		_ = dispatcher.MatchLabelUpdate(label(s.lobby))
		logger.Info("room %s started with %d players", s.lobby.Code, len(s.lobby.Players))
		broadcastLobby(logger, dispatcher, s)
		started, _ := json.Marshal(protocol.GameStarted{Players: lobbyPayload(s.lobby).Players})
		if err := dispatcher.BroadcastMessage(protocol.OpGameStarted, started, nil, nil, true); err != nil {
			logger.Error("broadcast GAME_STARTED: %v", err)
		}
	case protocol.OpInputMove:
		if !s.started() {
			return
		}
		seq, ix, iz, ok := protocol.DecodeInputMove(m.GetData())
		if !ok {
			logger.Debug("bad INPUT_MOVE from %s", sender.GetUserId())
			return
		}
		next, err := rules.ApplyInput(s.sim, sender.GetUserId(), seq, ix, iz, movement.ShipLayout)
		if err != nil {
			logger.Debug("input from %s dropped: %v", sender.GetUserId(), err)
			return
		}
		s.sim = next
	default:
		logger.Debug("dropping unknown opcode %d from %s", m.GetOpCode(), sender.GetUserId())
	}
}

func sendError(logger runtime.Logger, dispatcher runtime.MatchDispatcher, to runtime.Presence, err error) {
	ge := protocol.GameError{Message: err.Error()}
	switch {
	case errors.Is(err, rules.ErrNotHost):
		ge.Code, ge.Message = protocol.ErrCodeNotHost, "Only the host can start the game"
	case errors.Is(err, rules.ErrNotEnoughPlayers):
		ge.Code, ge.Message = protocol.ErrCodeNotEnoughPlayers, "Not enough players to start"
	case errors.Is(err, rules.ErrAlreadyStarted):
		ge.Code, ge.Message = protocol.ErrCodeAlreadyStarted, "The game has already started"
	}
	b, _ := json.Marshal(ge)
	if err := dispatcher.BroadcastMessage(protocol.OpGameError, b, []runtime.Presence{to}, nil, true); err != nil {
		logger.Error("send GAME_ERROR: %v", err)
	}
}

// sendSnapshots sends each player the positions plus their own last applied input.
// M4 replaces "everyone sees everyone" with per-recipient visibility filtering.
func sendSnapshots(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState) {
	entries := make([]int64, 0, len(s.sim.Players)*protocol.SnapshotEntryLen)
	for _, p := range s.sim.Players {
		entries = append(entries,
			int64(p.Slot),
			int64(math.Round(p.State.X*1000)),
			int64(math.Round(p.State.Z*1000)),
			int64(movement.ShipLayout.LevelIndex(p.State.Level)),
			int64(math.Round(p.State.Heading*100)),
		)
	}
	for _, p := range s.sim.Players {
		presence := s.presenceOf(p.UserID)
		if presence == nil {
			continue
		}
		payload := protocol.EncodeSnapshot(s.sim.Tick, p.LastSeq, entries)
		if err := dispatcher.BroadcastMessage(protocol.OpStateSnapshot, payload, []runtime.Presence{presence}, nil, false); err != nil {
			logger.Warn("send snapshot: %v", err)
		}
	}
}

func (s *roomState) presenceOf(userID string) runtime.Presence {
	for _, p := range s.lobby.Players {
		if p.UserID == userID {
			return s.presences[p.SessionID]
		}
	}
	return nil
}

func lobbyPayload(l rules.Lobby) protocol.LobbyState {
	players := make([]protocol.LobbyPlayer, len(l.Players))
	for i, p := range l.Players {
		players[i] = protocol.LobbyPlayer{ID: p.UserID, Name: p.Name}
	}
	return protocol.LobbyState{
		Code: l.Code, Phase: string(l.Phase), HostID: l.HostID,
		MinPlayers: l.MinPlayers, MaxPlayers: rules.MaxPlayers, Players: players,
	}
}

func broadcastLobby(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState) {
	b, err := json.Marshal(lobbyPayload(s.lobby))
	if err != nil {
		logger.Error("marshal lobby: %v", err)
		return
	}
	if err := dispatcher.BroadcastMessage(protocol.OpStateLobby, b, nil, nil, true); err != nil {
		logger.Error("broadcast STATE_LOBBY: %v", err)
	}
}

func (h *handler) MatchTerminate(ctx context.Context, _ runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, _ runtime.MatchDispatcher, _ int64, state interface{}, _ int) interface{} {
	s := state.(*roomState)
	s.rememberMatchID(ctx)
	h.registry.Remove(s.lobby.Code, s.matchID)
	return s
}

// rememberMatchID fills matchID from the context if MatchInit did not have it.
func (s *roomState) rememberMatchID(ctx context.Context) {
	if s.matchID == "" {
		s.matchID, _ = ctx.Value(runtime.RUNTIME_CTX_MATCH_ID).(string)
	}
}

func (h *handler) MatchSignal(_ context.Context, _ runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, _ runtime.MatchDispatcher, _ int64, state interface{}, _ string) (interface{}, string) {
	return state, ""
}
