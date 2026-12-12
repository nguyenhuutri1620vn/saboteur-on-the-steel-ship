// Package match is the Nakama authoritative match handler for one room. It keeps
// Nakama-specific plumbing here and delegates game rules to package rules.
package match

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"math/rand/v2"

	"github.com/heroiclabs/nakama-common/runtime"

	"steelmutiny/server/movement"
	"steelmutiny/server/protocol"
	"steelmutiny/server/rules"
	"steelmutiny/server/visibility"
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
	ParamDevMode    = "devMode"
)

// roomState is the per-match state Nakama passes between callbacks.
type roomState struct {
	matchID      string
	lobby        rules.Lobby
	presences    map[string]runtime.Presence // by session id
	pendingNames map[string]string           // session id → name from join metadata
	emptyTicks   int
	sim          rules.Sim // valid once lobby.Phase == PhaseStarted
	roles        map[string]rules.Role
	tasks        map[string]rules.PlayerTasks
	voyage       int
	devMode      bool
	// M6: eliminations and meetings.
	dead      map[string]bool
	bodies    []body
	nextKill  map[string]int64 // tick from which each saboteur may eliminate again
	freeze    map[string]int   // inputs left to hold still after an elimination
	bellsUsed map[string]int
	meeting   *rules.Meeting
	sabotage  rules.Sabotages
	// M8: players whose session dropped mid-match keep their slot until this sim tick (R10).
	reconnectUntil map[string]int64
	// slots is the GAME_STARTED player list, fixed at start: the lobby list shrinks when
	// a player is dropped, but slot numbers never change during a match.
	slots []protocol.LobbyPlayer
}

// body lies where a player was eliminated until the next meeting (R4).
type body struct {
	slot  int
	x, z  float64
	level string
}

// StationTolerance is extra distance allowed over the layout's station radius (latency).
const StationTolerance = 0.5

func (s *roomState) started() bool { return s.lobby.Phase == rules.PhaseStarted }

type handler struct {
	registry *Registry
	// intn picks saboteurs; math/rand/v2's global source is randomly seeded. Tests override it.
	intn func(int) int
}

// NewHandler returns the factory registered with initializer.RegisterMatch.
func NewHandler(reg *Registry) func(context.Context, runtime.Logger, *sql.DB, runtime.NakamaModule) (runtime.Match, error) {
	return func(context.Context, runtime.Logger, *sql.DB, runtime.NakamaModule) (runtime.Match, error) {
		return &handler{registry: reg, intn: rand.IntN}, nil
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
	devMode, _ := params[ParamDevMode].(bool)
	s := &roomState{
		devMode:      devMode,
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
		if s.started() {
			// Only members can join mid-game (CanJoin): either the same account on a new
			// session, or a player back inside the reconnect window (R10). Catch them up.
			delete(s.reconnectUntil, p.GetUserId())
			s.sim = rules.ResetInputSeq(s.sim, p.GetUserId())
			sendGameStarted(logger, dispatcher, s, []runtime.Presence{p})
			sendRole(logger, dispatcher, s, p)
			sendTaskState(logger, dispatcher, s, p)
			sendJSON(logger, dispatcher, protocol.OpStateVoyage, protocol.Voyage{Percent: s.voyage}, []runtime.Presence{p})
			if s.dead[p.GetUserId()] {
				sendJSON(logger, dispatcher, protocol.OpKillYou, struct{}{}, []runtime.Presence{p})
			}
			// Always sent ("ended" if none) so a client that missed a meeting's end closes it.
			sendJSON(logger, dispatcher, protocol.OpMeetingState, meetingPayload(s), []runtime.Presence{p})
			sendJSON(logger, dispatcher, protocol.OpStateSabotage, sabotagePayload(s), []runtime.Presence{p})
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
		if s.started() {
			// Mid-match the slot is kept for the reconnect window (R10).
			s.lobby, removed = rules.Disconnect(s.lobby, p.GetUserId(), sid)
			if removed {
				if s.reconnectUntil == nil {
					s.reconnectUntil = map[string]int64{}
				}
				s.reconnectUntil[p.GetUserId()] = s.sim.Tick + rules.ReconnectTicks
				logger.Info("room %s: %s disconnected, slot kept", s.lobby.Code, p.GetUserId())
			}
		} else {
			s.lobby, removed = rules.Leave(s.lobby, p.GetUserId(), sid)
		}
		changed = changed || removed
	}
	if changed {
		broadcastLobby(logger, dispatcher, s)
	}
	return s
}

// expireDisconnects drops players whose reconnect window ran out: they count as
// eliminated with no body (R10).
func expireDisconnects(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState) {
	expired := rules.ExpiredDisconnects(s.reconnectUntil, s.sim.Tick)
	if len(expired) == 0 {
		return
	}
	for _, id := range expired {
		delete(s.reconnectUntil, id)
		s.lobby, _ = rules.Leave(s.lobby, id, "")
		s.sim = rules.RemovePlayer(s.sim, id)
		delete(s.tasks, id)
		s.dead[id] = true
		logger.Info("room %s: %s did not reconnect, eliminated", s.lobby.Code, id)
	}
	broadcastLobby(logger, dispatcher, s)
	updateVoyageAndCheckWin(logger, dispatcher, s, true)
}

func (h *handler) MatchLoop(ctx context.Context, logger runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, dispatcher runtime.MatchDispatcher, _ int64, state interface{}, messages []runtime.MatchData) interface{} {
	s := state.(*roomState)
	s.rememberMatchID(ctx)
	if s.started() {
		s.sim = rules.AdvanceTick(s.sim)
		expireDisconnects(logger, dispatcher, s)
	}
	for _, m := range messages {
		h.handleMessage(logger, dispatcher, s, m)
	}
	if s.started() && s.meeting != nil {
		advanceMeeting(logger, dispatcher, s)
	} else if s.started() {
		advanceSabotage(logger, dispatcher, s)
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
		s.slots = lobbyPayload(s.lobby).Players
		s.roles = rules.AssignRoles(userIDs(s.lobby), rules.SaboteurCount, forcedSaboteur(s, m.GetData()), h.intn)
		_ = dispatcher.MatchLabelUpdate(label(s.lobby))
		logger.Info("room %s started with %d players", s.lobby.Code, len(s.lobby.Players))
		broadcastLobby(logger, dispatcher, s)
		s.tasks = map[string]rules.PlayerTasks{}
		s.voyage = 0
		s.dead = map[string]bool{}
		s.bodies = nil
		s.nextKill = map[string]int64{}
		s.freeze = map[string]int{}
		s.bellsUsed = map[string]int{}
		s.meeting = nil
		s.sabotage = rules.NewSabotages(s.sim.Tick)
		for _, p := range s.lobby.Players {
			s.nextKill[p.UserID] = s.sim.Tick + rules.KillGraceTicks
		}
		sendGameStarted(logger, dispatcher, s, nil)
		for _, p := range s.lobby.Players {
			s.tasks[p.UserID] = rules.NewPlayerTasks()
			if presence := s.presences[p.SessionID]; presence != nil {
				sendRole(logger, dispatcher, s, presence)
				sendTaskState(logger, dispatcher, s, presence)
			}
		}
		broadcastJSON(logger, dispatcher, protocol.OpStateVoyage, protocol.Voyage{Percent: 0})
	case protocol.OpInputMove:
		if !s.started() {
			return
		}
		in, ok := protocol.DecodeInputMove(m.GetData())
		if !ok {
			logger.Debug("bad INPUT_MOVE from %s", sender.GetUserId())
			return
		}
		uid := sender.GetUserId()
		scale := 1.0
		switch {
		case s.meeting != nil || s.freeze[uid] > 0:
			// Held still (meeting, or the ~1 s after an elimination). Scale 0 keeps the
			// input sequence and token bucket identical to the client's prediction.
			scale = 0
		case s.tasks[uid].Carrying():
			scale = rules.CarrySpeedScale
		}
		next, err := rules.ApplyInput(s.sim, uid, in.Seq, in.IX, in.IZ, in.Look, scale, movement.ShipLayout)
		if err != nil {
			logger.Debug("input from %s dropped: %v", uid, err)
			return
		}
		s.sim = next
		if s.meeting == nil && s.freeze[uid] > 0 {
			s.freeze[uid]--
		}
	case protocol.OpTaskStart, protocol.OpTaskCancel, protocol.OpTaskComplete:
		if s.started() && s.meeting == nil {
			h.handleTask(logger, dispatcher, s, sender, m)
		}
	case protocol.OpKillRequest:
		if s.started() {
			handleKill(logger, dispatcher, s, sender, m.GetData())
		}
	case protocol.OpMeetingReport, protocol.OpMeetingBell:
		if s.started() {
			handleMeetingCall(logger, dispatcher, s, sender, m.GetOpCode(), m.GetData())
		}
	case protocol.OpVoteCast:
		if s.started() {
			handleVote(logger, dispatcher, s, sender, m.GetData())
		}
	case protocol.OpSabotageStart, protocol.OpSabotageFix, protocol.OpSabotageHold:
		if s.started() {
			handleSabotage(logger, dispatcher, s, sender, m.GetOpCode(), m.GetData())
		}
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

func (h *handler) handleTask(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, sender runtime.Presence, m runtime.MatchData) {
	userID := sender.GetUserId()
	pt, ok := s.tasks[userID]
	if !ok {
		return
	}
	if m.GetOpCode() == protocol.OpTaskCancel {
		s.tasks[userID] = rules.CancelTask(pt)
		return
	}
	var req protocol.StationRequest
	if err := json.Unmarshal(m.GetData(), &req); err != nil || !nearStation(s, userID, req.Station) {
		logger.Debug("task request from %s rejected: bad payload or too far from %q", userID, req.Station)
		return
	}
	if m.GetOpCode() == protocol.OpTaskStart {
		next, err := rules.StartTask(pt, req.Station, s.sim.Tick)
		if err != nil {
			logger.Debug("TASK_START from %s: %v", userID, err)
			return
		}
		s.tasks[userID] = next
		return
	}
	next, res, err := rules.CompleteTask(pt, req.Station, s.sim.Tick)
	if err != nil {
		logger.Debug("TASK_COMPLETE from %s: %v", userID, err)
		// Resync the client so its list never drifts from ours.
		sendTaskState(logger, dispatcher, s, sender)
		return
	}
	s.tasks[userID] = next
	sendTaskState(logger, dispatcher, s, sender)
	// Saboteurs' fake tasks (R8): private progress only, no voyage, no visual effect.
	if s.roles[userID] != rules.RoleSailor {
		return
	}
	if res.Effect != "" {
		broadcastJSON(logger, dispatcher, protocol.OpTaskEffect, protocol.TaskEffect{Station: res.Effect})
	}
	if res.TaskDone {
		updateVoyageAndCheckWin(logger, dispatcher, s, false)
	}
}

// nearStation checks the server-side position against the station (never trust the client).
func nearStation(s *roomState, userID, stationID string) bool {
	st := movement.ShipLayout.FindStation(stationID)
	if st == nil {
		return false
	}
	for _, p := range s.sim.Players {
		if p.UserID == userID {
			if p.State.Level != st.Level {
				return false
			}
			d := math.Hypot(p.State.X-st.Pos[0], p.State.Z-st.Pos[1])
			return d <= movement.ShipLayout.StationRadius+StationTolerance
		}
	}
	return false
}

// updateVoyageAndCheckWin recomputes the bar and checks every win condition. crewChanged
// is true after an elimination, ejection or leave (enables the head-count conditions).
func updateVoyageAndCheckWin(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, crewChanged bool) bool {
	percent := rules.VoyagePercent(s.tasks, s.roles)
	if percent != s.voyage {
		s.voyage = percent
		broadcastJSON(logger, dispatcher, protocol.OpStateVoyage, protocol.Voyage{Percent: percent})
	}
	sailors, saboteurs := rules.Living(s.roles, s.dead)
	over, ok := rules.CheckWin(rules.WinState{
		VoyagePercent: percent, LivingSailors: sailors, LivingSaboteurs: saboteurs, CheckCrew: crewChanged,
	})
	if ok {
		endGame(logger, dispatcher, s, over)
	}
	return ok
}

// endGame announces the winner and every role, then reopens the lobby for the next match.
func endGame(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, over rules.GameOver) {
	reveal := make([]protocol.RoleReveal, 0, len(s.lobby.Players))
	for _, p := range s.lobby.Players {
		reveal = append(reveal, protocol.RoleReveal{ID: p.UserID, Name: p.Name, Role: string(s.roles[p.UserID])})
	}
	logger.Info("room %s over: %s win (%s)", s.lobby.Code, over.Winner, over.Reason)
	broadcastJSON(logger, dispatcher, protocol.OpGameOver, protocol.GameOver{Winner: over.Winner, Reason: over.Reason, Roles: reveal})
	s.lobby = rules.DropDisconnected(rules.ReturnToLobby(s.lobby))
	s.reconnectUntil = nil
	s.slots = nil
	s.sim = rules.Sim{}
	s.roles = nil
	s.tasks = nil
	s.voyage = 0
	s.dead, s.bodies, s.nextKill, s.freeze, s.bellsUsed, s.meeting = nil, nil, nil, nil, nil, nil
	s.sabotage = rules.Sabotages{}
	_ = dispatcher.MatchLabelUpdate(label(s.lobby))
	broadcastLobby(logger, dispatcher, s)
}

func sendTaskState(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, to runtime.Presence) {
	pt, ok := s.tasks[to.GetUserId()]
	if !ok {
		return
	}
	entries := make([]protocol.TaskStateEntry, len(rules.MVPTasks))
	for i, def := range rules.MVPTasks {
		entries[i] = protocol.TaskStateEntry{ID: def.ID, Steps: append([]bool(nil), pt.Done[i]...)}
	}
	sendJSON(logger, dispatcher, protocol.OpTaskState,
		protocol.TaskState{Tasks: entries, Active: pt.Active, Carrying: pt.Carrying()}, []runtime.Presence{to})
}

func broadcastJSON(logger runtime.Logger, dispatcher runtime.MatchDispatcher, op int64, v interface{}) {
	sendJSON(logger, dispatcher, op, v, nil)
}

func sendJSON(logger runtime.Logger, dispatcher runtime.MatchDispatcher, op int64, v interface{}, to []runtime.Presence) {
	b, err := json.Marshal(v)
	if err != nil {
		logger.Error("marshal op %d: %v", op, err)
		return
	}
	if err := dispatcher.BroadcastMessage(op, b, to, nil, true); err != nil {
		logger.Error("send op %d: %v", op, err)
	}
}

func userIDs(l rules.Lobby) []string {
	ids := make([]string, len(l.Players))
	for i, p := range l.Players {
		ids[i] = p.UserID
	}
	return ids
}

// forcedSaboteur reads the dev-only {"saboteur": userId} from GAME_START (R11).
func forcedSaboteur(s *roomState, data []byte) string {
	if !s.devMode || len(data) == 0 {
		return ""
	}
	var req protocol.GameStartRequest
	if err := json.Unmarshal(data, &req); err != nil {
		return ""
	}
	return req.Saboteur
}

func sendGameStarted(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, to []runtime.Presence) {
	b, _ := json.Marshal(protocol.GameStarted{Players: s.slots})
	if err := dispatcher.BroadcastMessage(protocol.OpGameStarted, b, to, nil, true); err != nil {
		logger.Error("send GAME_STARTED: %v", err)
	}
}

// sendRole tells one player their own role, privately. Never broadcast this.
func sendRole(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, to runtime.Presence) {
	userID := to.GetUserId()
	b, _ := json.Marshal(protocol.GameRole{Role: string(s.roles[userID]), Teammates: rules.Teammates(s.roles, userID)})
	if err := dispatcher.BroadcastMessage(protocol.OpGameRole, b, []runtime.Presence{to}, nil, true); err != nil {
		logger.Error("send GAME_ROLE: %v", err)
	}
}

func observer(p rules.SimPlayer) visibility.Observer {
	return visibility.Observer{X: p.State.X, Z: p.State.Z, Level: p.State.Level, Look: p.Look}
}

func appendEntry(entries []int64, slot int, st movement.State, flags int64) []int64 {
	return append(entries,
		int64(slot),
		int64(math.Round(st.X*1000)),
		int64(math.Round(st.Z*1000)),
		int64(movement.ShipLayout.LevelIndex(st.Level)),
		int64(math.Round(st.Heading*100)),
		flags,
	)
}

// sendSnapshots sends each player their own state (+ ack) and only the players they
// can see (server-side visibility filtering, R5). Nothing else leaves the server.
func sendSnapshots(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState) {
	entries := make([]int64, 0, len(s.sim.Players)*protocol.SnapshotEntryLen)
	for _, p := range s.sim.Players {
		presence := s.presenceOf(p.UserID)
		if presence == nil {
			continue
		}
		viewer := observer(p)
		ghostView := s.dead[p.UserID] // ghosts see everyone; the living never see ghosts (R3)
		// Power cut (R6): shorter ranges inside and on deck, saboteurs see further.
		interior, deck := rules.VisionRanges(s.sabotage, s.roles[p.UserID], visibility.InteriorRange, visibility.DeckRange)
		entries = appendEntry(entries[:0], p.Slot, p.State, ghostFlag(s, p.UserID))
		for _, o := range s.sim.Players {
			if o.UserID == p.UserID {
				continue
			}
			if s.dead[o.UserID] {
				if ghostView {
					entries = appendEntry(entries, o.Slot, o.State, protocol.FlagGhost)
				}
			} else if ghostView || visibility.CanSeeRange(viewer, observer(o), movement.ShipLayout, interior, deck) {
				entries = appendEntry(entries, o.Slot, o.State, 0)
			}
		}
		for _, b := range s.bodies {
			bo := visibility.Observer{X: b.x, Z: b.z, Level: b.level}
			if ghostView || visibility.CanSeeRange(viewer, bo, movement.ShipLayout, interior, deck) {
				entries = appendEntry(entries, b.slot, movement.State{X: b.x, Z: b.z, Level: b.level}, protocol.FlagBody)
			}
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
		players[i] = protocol.LobbyPlayer{ID: p.UserID, Name: p.Name, Connected: p.SessionID != ""}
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
