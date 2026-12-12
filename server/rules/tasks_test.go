package rules

import (
	"errors"
	"testing"
)

func complete(t *testing.T, pt PlayerTasks, station string, tick int64) (PlayerTasks, TaskResult) {
	t.Helper()
	pt, err := StartTask(pt, station, tick)
	if err != nil {
		t.Fatalf("start %s: %v", station, err)
	}
	pt, res, err := CompleteTask(pt, station, tick+200)
	if err != nil {
		t.Fatalf("complete %s: %v", station, err)
	}
	return pt, res
}

func TestEveryPlayerGetsTheFourMVPTasks(t *testing.T) {
	pt := NewPlayerTasks()
	if len(pt.Done) != 4 || pt.CompletedTasks() != 0 {
		t.Fatalf("tasks = %+v", pt)
	}
	ids := []string{}
	for _, d := range MVPTasks {
		ids = append(ids, d.ID)
	}
	if want := []string{"T01", "T04", "T08", "T10"}; len(ids) != 4 || ids[0] != want[0] || ids[3] != want[3] {
		t.Fatalf("ids = %v", ids)
	}
}

func TestMinimumDuration(t *testing.T) {
	pt, _ := StartTask(NewPlayerTasks(), "crows-nest", 100)
	if _, _, err := CompleteTask(pt, "crows-nest", 219); !errors.Is(err, ErrTooFast) {
		t.Fatalf("err = %v", err)
	}
	if _, res, err := CompleteTask(pt, "crows-nest", 220); err != nil || !res.TaskDone {
		t.Fatalf("res=%+v err=%v", res, err)
	}
}

func TestCompleteRequiresMatchingStart(t *testing.T) {
	if _, _, err := CompleteTask(NewPlayerTasks(), "furnace", 999); !errors.Is(err, ErrNotActive) {
		t.Fatalf("err = %v", err)
	}
	pt, _ := StartTask(NewPlayerTasks(), "furnace", 0)
	if _, _, err := CompleteTask(pt, "crows-nest", 999); !errors.Is(err, ErrNotActive) {
		t.Fatalf("err = %v", err)
	}
	if _, _, err := CompleteTask(CancelTask(pt), "furnace", 999); !errors.Is(err, ErrNotActive) {
		t.Fatalf("after cancel err = %v", err)
	}
}

func TestOrderedStepsAndCarrying(t *testing.T) {
	pt := NewPlayerTasks()
	if _, err := StartTask(pt, "bow-turret", 0); !errors.Is(err, ErrNotDoable) {
		t.Fatalf("turret before shell: %v", err)
	}
	pt, res := complete(t, pt, "ammo-store", 0)
	if res.TaskDone || !pt.Carrying() {
		t.Fatalf("after shell: res=%+v carrying=%v", res, pt.Carrying())
	}
	pt, res = complete(t, pt, "bow-turret", 400)
	if !res.TaskDone || res.Effect != "bow-turret" || pt.Carrying() {
		t.Fatalf("after load: res=%+v carrying=%v", res, pt.Carrying())
	}
}

func TestUnorderedCratesAndNoRepeats(t *testing.T) {
	pt := NewPlayerTasks()
	pt, res := complete(t, pt, "crate-c", 0)
	pt, _ = complete(t, pt, "crate-a", 200)
	if res.TaskDone || pt.CompletedTasks() != 0 {
		t.Fatal("T08 done too early")
	}
	pt, res = complete(t, pt, "crate-b", 400)
	if !res.TaskDone || res.Effect != "" {
		t.Fatalf("res = %+v (T08 is not visual)", res)
	}
	if _, err := StartTask(pt, "crate-a", 600); !errors.Is(err, ErrNotDoable) {
		t.Fatal("repeated a finished step")
	}
	if _, err := StartTask(pt, "nowhere", 600); !errors.Is(err, ErrNotDoable) {
		t.Fatal("unknown station accepted")
	}
}

func TestFunctionsDoNotMutateTasks(t *testing.T) {
	pt, _ := StartTask(NewPlayerTasks(), "furnace", 0)
	_, _, _ = CompleteTask(pt, "furnace", 100)
	if pt.Done[1][0] || pt.Active != "furnace" {
		t.Fatal("input mutated")
	}
}

func TestVoyagePercentCountsSailorsOnly(t *testing.T) {
	roles := map[string]Role{"s1": RoleSailor, "s2": RoleSailor, "bad": RoleSaboteur}
	all := NewPlayerTasks()
	for _, st := range []string{"crows-nest", "furnace", "crate-a", "crate-b", "crate-c", "ammo-store", "bow-turret"} {
		all, _ = complete(t, all, st, 0)
	}
	tasks := map[string]PlayerTasks{"s1": all, "s2": NewPlayerTasks(), "bad": all}
	if got := VoyagePercent(tasks, roles); got != 50 {
		t.Fatalf("percent = %d (saboteur must not count)", got)
	}
	tasks["s2"] = all
	if got := VoyagePercent(tasks, roles); got != 100 {
		t.Fatalf("percent = %d", got)
	}
	one := NewPlayerTasks()
	one, _ = complete(t, one, "furnace", 0)
	if got := VoyagePercent(map[string]PlayerTasks{"s1": one, "s2": NewPlayerTasks()}, roles); got != 12 {
		t.Fatalf("1 of 8 tasks = %d%%, want floor(12.5)=12", got)
	}
	if VoyagePercent(map[string]PlayerTasks{}, roles) != 0 {
		t.Fatal("no sailors")
	}
}
