package rules

import "testing"

func sab(tick int64) SabotageCheck { return SabotageCheck{Role: RoleSaboteur, Tick: tick} }

func TestStartSabotageRules(t *testing.T) {
	s := NewSabotages(0)
	if _, err := StartSabotage(s, SabotagePowerCut, sab(SabotageGraceTicks-1)); err != ErrSabotageCooldown {
		t.Fatalf("grace: %v", err)
	}
	if _, err := StartSabotage(s, SabotagePowerCut, SabotageCheck{Role: RoleSailor, Tick: 1000}); err != ErrNotSaboteur {
		t.Fatalf("sailor: %v", err)
	}
	if _, err := StartSabotage(s, SabotagePowerCut, SabotageCheck{Role: RoleSaboteur, Dead: true, Tick: 1000}); err != ErrNotSaboteur {
		t.Fatalf("ghost: %v", err)
	}
	if _, err := StartSabotage(s, SabotagePowerCut, SabotageCheck{Role: RoleSaboteur, MeetingActive: true, Tick: 1000}); err != ErrMeetingActive {
		t.Fatalf("meeting: %v", err)
	}
	if _, err := StartSabotage(s, "S99", sab(1000)); err != ErrUnknownSabotage {
		t.Fatalf("unknown: %v", err)
	}
	s2, err := StartSabotage(s, SabotagePowerCut, sab(1000))
	if err != nil || !s2.PowerCut || s.PowerCut {
		t.Fatalf("start: %v", err)
	}
	// Shared cooldown.
	if _, err := StartSabotage(s2, SabotageBoiler, sab(1000+SabotageCooldownTicks-1)); err != ErrSabotageCooldown {
		t.Fatalf("cooldown: %v", err)
	}
	s3, err := StartSabotage(s2, SabotageBoiler, sab(1000+SabotageCooldownTicks))
	if err != nil || !s3.Boiler || !s3.PowerCut || s3.BoilerEnds != 1000+SabotageCooldownTicks+BoilerTicks {
		t.Fatalf("boiler: %v %+v", err, s3)
	}
	// One critical at a time.
	if _, err := StartSabotage(s3, SabotageBoiler, sab(5000)); err != ErrSabotageActive {
		t.Fatalf("second critical: %v", err)
	}
	if !s3.CriticalActive() {
		t.Fatal("critical not reported")
	}
}

func TestPowerCutFixAndRange(t *testing.T) {
	s, _ := StartSabotage(NewSabotages(0), SabotagePowerCut, sab(1000))
	if i, d := VisionRanges(s, RoleSailor, 10, 18); i != 3.5 || d != 6 {
		t.Fatalf("sailor power cut ranges %v %v", i, d)
	}
	if i, d := VisionRanges(s, RoleSaboteur, 10, 18); i != 7 || d != 10 {
		t.Fatalf("saboteur power cut ranges %v %v", i, d)
	}
	s, err := FixPowerCut(s)
	if err != nil || s.PowerCut || func() bool { i, d := VisionRanges(s, RoleSailor, 10, 18); return i != 10 || d != 18 }() {
		t.Fatalf("fix: %v", err)
	}
	if _, err := FixPowerCut(s); err != ErrNothingToFix {
		t.Fatalf("double fix: %v", err)
	}
}

func TestBoilerNeedsTwoHoldersTogether(t *testing.T) {
	s, _ := StartSabotage(NewSabotages(0), SabotageBoiler, sab(1000))
	s, _ = SetValve(s, StationValveA, "u1", true, 1010)
	// The same player cannot hold both: grabbing B releases A.
	s, _ = SetValve(s, StationValveB, "u1", true, 1011)
	if s.Valves[StationValveA] != "" || s.BothHeldSince != -1 {
		t.Fatalf("one player holds both: %+v", s)
	}
	if _, err := SetValve(s, StationValveB, "u2", true, 1012); err != ErrSabotageActive {
		t.Fatalf("valve taken: %v", err)
	}
	s, _ = SetValve(s, StationValveA, "u2", true, 1020)
	if s.BothHeldSince != 1020 {
		t.Fatalf("both since %d", s.BothHeldSince)
	}
	if _, ev := AdvanceSabotages(s, 1020+ValveHoldTicks-1); ev != SabotageNone {
		t.Fatal("fixed too early")
	}
	// Letting go resets the hold timer.
	r := ReleaseHolder(s, "u1", 1030)
	if r.BothHeldSince != -1 {
		t.Fatal("release did not reset")
	}
	s, ev := AdvanceSabotages(s, 1020+ValveHoldTicks)
	if ev != BoilerFixed || s.Boiler {
		t.Fatalf("not fixed: %v", ev)
	}
}

func TestBoilerExplodes(t *testing.T) {
	s, _ := StartSabotage(NewSabotages(0), SabotageBoiler, sab(1000))
	if _, ev := AdvanceSabotages(s, 1000+BoilerTicks-1); ev != SabotageNone {
		t.Fatal("exploded early")
	}
	if _, ev := AdvanceSabotages(s, 1000+BoilerTicks); ev != BoilerExploded {
		t.Fatal("did not explode")
	}
	stopped := StopAll(s, 2000)
	if stopped.Boiler || stopped.PowerCut || stopped.NextTick != 2000+SabotageGraceTicks {
		t.Fatalf("stop all: %+v", stopped)
	}
}
