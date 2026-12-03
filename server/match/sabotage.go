package match

import (
	"encoding/json"
	"sort"

	"github.com/heroiclabs/nakama-common/runtime"

	"steelmutiny/server/protocol"
	"steelmutiny/server/rules"
)

// Sabotages S01 (boiler) and S03 (power cut), RAW_REQUIREMENT §7, R6, R7.

func handleSabotage(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState, sender runtime.Presence, op int64, data []byte) {
	uid := sender.GetUserId()
	if _, ok := s.simPlayer(uid); !ok {
		return
	}
	var err error
	next := s.sabotage
	switch op {
	case protocol.OpSabotageStart:
		var req protocol.SabotageRequest
		if json.Unmarshal(data, &req) != nil {
			return
		}
		next, err = rules.StartSabotage(s.sabotage, req.Kind, rules.SabotageCheck{
			Role: s.roles[uid], Dead: s.dead[uid], MeetingActive: s.meeting != nil, Tick: s.sim.Tick,
		})
		if err == nil {
			logger.Info("room %s: sabotage %s", s.lobby.Code, req.Kind)
		}
	case protocol.OpSabotageFix:
		var req protocol.StationRequest
		if json.Unmarshal(data, &req) != nil || s.meeting != nil || s.dead[uid] ||
			req.Station != rules.StationBreakers || !nearStation(s, uid, req.Station) {
			return
		}
		next, err = rules.FixPowerCut(s.sabotage)
	case protocol.OpSabotageHold:
		var req protocol.ValveRequest
		if json.Unmarshal(data, &req) != nil || s.meeting != nil {
			return
		}
		if req.Hold && (s.dead[uid] || !nearStation(s, uid, req.Station)) {
			return
		}
		next, err = rules.SetValve(s.sabotage, req.Station, uid, req.Hold, s.sim.Tick)
	}
	if err != nil {
		logger.Debug("sabotage request from %s rejected: %v", uid, err)
		return
	}
	s.sabotage = next
	broadcastJSON(logger, dispatcher, protocol.OpStateSabotage, sabotagePayload(s))
}

// advanceSabotage drops holders who walked away or died, then fixes or explodes the boiler.
func advanceSabotage(logger runtime.Logger, dispatcher runtime.MatchDispatcher, s *roomState) {
	if !s.sabotage.Boiler {
		return
	}
	changed := false
	for st, uid := range s.sabotage.Valves {
		if s.dead[uid] || !nearStation(s, uid, st) {
			s.sabotage = rules.ReleaseHolder(s.sabotage, uid, s.sim.Tick)
			changed = true
		}
	}
	next, ev := rules.AdvanceSabotages(s.sabotage, s.sim.Tick)
	s.sabotage = next
	switch ev {
	case rules.BoilerExploded:
		over, _ := rules.CheckWin(rules.WinState{BoilerExploded: true})
		endGame(logger, dispatcher, s, over)
		return
	case rules.BoilerFixed:
		logger.Info("room %s: boiler fixed", s.lobby.Code)
		changed = true
	}
	if changed {
		broadcastJSON(logger, dispatcher, protocol.OpStateSabotage, sabotagePayload(s))
	}
}

func sabotagePayload(s *roomState) protocol.SabotageState {
	out := protocol.SabotageState{PowerCut: s.sabotage.PowerCut}
	if s.sabotage.Boiler {
		held := []string{}
		for st := range s.sabotage.Valves {
			held = append(held, st)
		}
		sort.Strings(held)
		out.Boiler = &protocol.BoilerState{
			EndsInMs: max(0, (s.sabotage.BoilerEnds-s.sim.Tick)*1000/TickRate),
			Held:     held,
		}
	}
	return out
}
