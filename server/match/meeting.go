package match

import (
	"encoding/json"
	"math"
	"sort"

	"github.com/heroiclabs/nakama-common/runtime"

	"steelmutiny/server/movement"
	"steelmutiny/server/protocol"
	"steelmutiny/server/rules"
	"steelmutiny/server/visibility"
)

// Eliminations, reports, the bell, meetings and votes (RAW_REQUIREMENT §8, §9).

func (s *roomState) simPlayer(userID string) (rules.SimPlayer, bool) {
	for _, p := range s.sim.Players {
		if p.UserID == userID {
			return p, true
		}
	}
	return rules.SimPlayer{}, false
}

func (s *roomState) slotPlayer(slot int) (rules.SimPlayer, bool) {
	for _, p := range s.sim.Players {
		if p.Slot == slot {
			return p, true
		}
	}
	return rules.SimPlayer{}, false
}

func ghostFlag(s *roomState, userID string) int64 {
	if s.dead[userID] {
		return protocol.FlagGhost
	}
	return 0
}

func handleKill(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, sender runtime.Presence, data []byte) {
	uid := sender.GetUserId()
	var req protocol.TargetRequest
	if err := json.Unmarshal(data, &req); err != nil || req.Target == nil {
		logger.Debug("bad KILL_REQUEST from %s", uid)
		return
	}
	killer, ok1 := s.simPlayer(uid)
	victim, ok2 := s.slotPlayer(*req.Target)
	if !ok1 || !ok2 {
		return
	}
	err := rules.CanKill(rules.KillCheck{
		KillerRole: s.roles[uid], TargetRole: s.roles[victim.UserID],
		KillerDead: s.dead[uid], TargetDead: s.dead[victim.UserID],
		Tick: s.sim.Tick, NextKillTick: s.nextKill[uid],
		Distance:      math.Hypot(killer.State.X-victim.State.X, killer.State.Z-victim.State.Z),
		SameLevel:     killer.State.Level == victim.State.Level,
		LineOfSight:   visibility.ClearLine(observer(killer), observer(victim), movement.ShipLayout),
		MeetingActive: s.meeting != nil,
	})
	if err != nil {
		logger.Debug("KILL_REQUEST from %s rejected: %v", uid, err)
		return
	}
	s.dead[victim.UserID] = true
	s.bodies = append(s.bodies, body{slot: victim.Slot, x: victim.State.X, z: victim.State.Z, level: victim.State.Level})
	s.nextKill[uid] = s.sim.Tick + rules.KillCooldownTicks
	s.freeze[uid] = rules.KillFreezeTicks
	if pt, ok := s.tasks[victim.UserID]; ok {
		s.tasks[victim.UserID] = rules.CancelTask(pt)
	}
	logger.Info("room %s: slot %d eliminated", s.lobby.Code, victim.Slot)
	// Only the victim is told. Everyone else learns from seeing the body (or the meeting).
	if p := s.presenceOf(victim.UserID); p != nil {
		sendJSON(logger, dispatcher, protocol.OpKillYou, struct{}{}, []runtime.Presence{p})
	}
	updateVoyageAndCheckWin(logger, dispatcher, s, true)
}

func handleMeetingCall(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, sender runtime.Presence, op int64, data []byte) {
	uid := sender.GetUserId()
	caller, ok := s.simPlayer(uid)
	if !ok || s.meeting != nil || s.dead[uid] {
		return
	}
	if op == protocol.OpMeetingBell {
		if s.bellsUsed[uid] >= rules.BellsPerPlayer || s.sabotage.CriticalActive() || !nearStation(s, uid, "bell") {
			logger.Debug("bell from %s rejected", uid)
			return
		}
		s.bellsUsed[uid]++
		startMeeting(logger, dispatcher, s, caller.Slot, rules.ReasonBell, -1)
		return
	}
	var req protocol.ReportRequest
	if err := json.Unmarshal(data, &req); err != nil || req.Body == nil {
		return
	}
	for _, b := range s.bodies {
		if b.slot != *req.Body {
			continue
		}
		bo := visibility.Observer{X: b.x, Z: b.z, Level: b.level}
		if math.Hypot(b.x-caller.State.X, b.z-caller.State.Z) > rules.ReportRange ||
			!visibility.ClearLine(observer(caller), bo, movement.ShipLayout) {
			logger.Debug("report from %s rejected: too far", uid)
			return
		}
		startMeeting(logger, dispatcher, s, caller.Slot, rules.ReasonBody, b.slot)
		return
	}
}

func startMeeting(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, callerSlot int, reason string, bodySlot int) {
	m := rules.NewMeeting(callerSlot, reason, bodySlot, s.sim.Tick)
	s.meeting = &m
	// All active sabotages stop (§9).
	hadSabotage := s.sabotage.PowerCut || s.sabotage.Boiler
	s.sabotage = rules.StopAll(s.sabotage, s.sim.Tick)
	if hadSabotage {
		broadcastJSON(logger, dispatcher, protocol.OpStateSabotage, sabotagePayload(s))
	}
	for id, pt := range s.tasks {
		s.tasks[id] = rules.CancelTask(pt)
	}
	logger.Info("room %s: meeting (%s) called by slot %d", s.lobby.Code, reason, callerSlot)
	broadcastJSON(logger, dispatcher, protocol.OpMeetingState, meetingPayload(s))
}

func handleVote(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, sender runtime.Presence, data []byte) {
	uid := sender.GetUserId()
	var req protocol.TargetRequest
	if s.meeting == nil || json.Unmarshal(data, &req) != nil || req.Target == nil {
		return
	}
	alive := map[int]bool{}
	for _, p := range s.sim.Players {
		if !s.dead[p.UserID] {
			alive[p.Slot] = true
		}
	}
	_, member := s.simPlayer(uid)
	next, err := rules.CastVote(*s.meeting, uid, member && !s.dead[uid], *req.Target, alive)
	if err != nil {
		logger.Debug("vote from %s rejected: %v", uid, err)
		return
	}
	s.meeting = &next
	broadcastJSON(logger, dispatcher, protocol.OpMeetingState, meetingPayload(s))
}

func livingPlayers(s *roomState) int {
	n := 0
	for _, p := range s.sim.Players {
		if !s.dead[p.UserID] {
			n++
		}
	}
	return n
}

func advanceMeeting(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState) {
	m, step := rules.AdvanceMeeting(*s.meeting, s.sim.Tick, livingPlayers(s))
	s.meeting = &m
	switch step {
	case rules.StepVoting:
		broadcastJSON(logger, dispatcher, protocol.OpMeetingState, meetingPayload(s))
	case rules.StepResult:
		if p, ok := s.slotPlayer(m.Result.Ejected); ok {
			s.dead[p.UserID] = true // thrown overboard: no body
		}
		broadcastJSON(logger, dispatcher, protocol.OpMeetingState, meetingPayload(s))
	case rules.StepEnded:
		s.meeting = nil
		if updateVoyageAndCheckWin(logger, dispatcher, s, m.Result.Ejected >= 0) {
			return
		}
		// Everyone respawns on the bridge; bodies are cleared; a fresh 15 s grace (§8, §9).
		s.sim = rules.RespawnAll(s.sim, movement.ShipLayout)
		s.bodies = nil
		for id := range s.nextKill {
			s.nextKill[id] = s.sim.Tick + rules.KillGraceTicks
		}
		s.sabotage = rules.NewSabotages(s.sim.Tick) // 15 s with no sabotage (R7)
		broadcastJSON(logger, dispatcher, protocol.OpMeetingState, meetingPayload(s))
	}
}

// meetingPayload builds MEETING_STATE. Votes stay anonymous: only who has voted.
func meetingPayload(s *roomState) protocol.MeetingState {
	dead := []int{}
	slotOf := map[string]int{}
	for _, p := range s.sim.Players {
		slotOf[p.UserID] = p.Slot
		if s.dead[p.UserID] {
			dead = append(dead, p.Slot)
		}
	}
	sort.Ints(dead)
	if s.meeting == nil {
		return protocol.MeetingState{Phase: "ended", Caller: -1, Body: -1, Dead: dead, Voted: []int{}}
	}
	m := s.meeting
	voted := []int{}
	for uid := range m.Votes {
		if slot, ok := slotOf[uid]; ok {
			voted = append(voted, slot)
		}
	}
	sort.Ints(voted)
	ms := protocol.MeetingState{
		Phase:    string(m.Phase),
		EndsInMs: max(0, (m.PhaseEnds-s.sim.Tick)*1000/TickRate),
		Caller:   m.CallerSlot, Reason: m.Reason, Body: m.BodySlot,
		Dead: dead, Voted: voted,
	}
	if m.Phase == rules.PhaseResult {
		r := &protocol.MeetingResult{Ejected: m.Result.Ejected, Counts: []protocol.VoteCount{}, Skip: m.Result.Skip}
		for slot, n := range m.Result.Counts {
			r.Counts = append(r.Counts, protocol.VoteCount{Slot: slot, Votes: n})
		}
		sort.Slice(r.Counts, func(i, j int) bool { return r.Counts[i].Slot < r.Counts[j].Slot })
		if p, ok := s.slotPlayer(m.Result.Ejected); ok {
			r.Role = string(s.roles[p.UserID]) // R9: role reveal on ejection is On
		}
		ms.Result = r
	}
	return ms
}
