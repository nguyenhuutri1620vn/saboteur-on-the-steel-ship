package rules

import "errors"

// Task errors (the handler logs and drops these).
var (
	ErrNotDoable = errors.New("station is not a doable step of an assigned task")
	ErrNotActive = errors.New("no task in progress at this station")
	ErrTooFast   = errors.New("task completed faster than its minimum duration")
)

// TaskDef describes one MVP task (RAW_REQUIREMENT §6, R1).
type TaskDef struct {
	ID      string
	Steps   []string // station ids
	Ordered bool     // steps must be done in order (multi-step tasks)
	// MinTicks is the minimum time from TASK_START to TASK_COMPLETE for each step.
	MinTicks int64
	// Visual tasks show an effect everyone can see when a sailor finishes them.
	Visual bool
}

// MVPTasks are assigned to every player (R1). Ticks are at 20 Hz.
var MVPTasks = []TaskDef{
	// MinTicks match the skill mini-games (~6–12 s for a skilled player).
	{ID: "T01", Steps: []string{"crows-nest"}, MinTicks: 120},
	{ID: "T04", Steps: []string{"furnace"}, MinTicks: 100, Visual: true},
	{ID: "T08", Steps: []string{"crate-a", "crate-b", "crate-c"}, MinTicks: 60},
	{ID: "T10", Steps: []string{"ammo-store", "bow-turret"}, Ordered: true, MinTicks: 60, Visual: true},
}

// CarrySpeedScale slows a player carrying a shell for T10 (§6 "move slowly while carrying").
const CarrySpeedScale = 0.6

// PlayerTasks is one player's task progress. Saboteurs get the same structure (R8).
type PlayerTasks struct {
	Done        [][]bool // [task][step], same order as MVPTasks
	Active      string   // station of the mini-game in progress, or ""
	ActiveSince int64    // tick the active step started
}

// NewPlayerTasks returns a fresh, all-undone task list.
func NewPlayerTasks() PlayerTasks {
	done := make([][]bool, len(MVPTasks))
	for i, t := range MVPTasks {
		done[i] = make([]bool, len(t.Steps))
	}
	return PlayerTasks{Done: done}
}

func (pt PlayerTasks) clone() PlayerTasks {
	done := make([][]bool, len(pt.Done))
	for i := range pt.Done {
		done[i] = append([]bool(nil), pt.Done[i]...)
	}
	pt.Done = done
	return pt
}

func findStep(station string) (task, step int) {
	for ti, t := range MVPTasks {
		for si, s := range t.Steps {
			if s == station {
				return ti, si
			}
		}
	}
	return -1, -1
}

// TaskDone reports whether every step of task index ti is done.
func (pt PlayerTasks) TaskDone(ti int) bool {
	for _, d := range pt.Done[ti] {
		if !d {
			return false
		}
	}
	return true
}

// CompletedTasks counts fully completed tasks.
func (pt PlayerTasks) CompletedTasks() int {
	n := 0
	for ti := range pt.Done {
		if pt.TaskDone(ti) {
			n++
		}
	}
	return n
}

// Carrying reports whether the player holds a shell (T10 picked up, not yet loaded).
func (pt PlayerTasks) Carrying() bool {
	for ti, t := range MVPTasks {
		if t.ID == "T10" {
			return pt.Done[ti][0] && !pt.Done[ti][1]
		}
	}
	return false
}

// Doable reports whether the station is an unfinished step the player may do now.
func (pt PlayerTasks) Doable(station string) bool {
	ti, si := findStep(station)
	if ti < 0 || pt.Done[ti][si] {
		return false
	}
	if MVPTasks[ti].Ordered {
		for k := 0; k < si; k++ {
			if !pt.Done[ti][k] {
				return false
			}
		}
	}
	return true
}

// StartTask opens the mini-game for a station (replacing any other open one).
func StartTask(pt PlayerTasks, station string, tick int64) (PlayerTasks, error) {
	if !pt.Doable(station) {
		return pt, ErrNotDoable
	}
	next := pt.clone()
	next.Active = station
	next.ActiveSince = tick
	return next, nil
}

// CancelTask closes the open mini-game without progress.
func CancelTask(pt PlayerTasks) PlayerTasks {
	next := pt.clone()
	next.Active = ""
	return next
}

// TaskResult says what a completed step achieved.
type TaskResult struct {
	TaskDone bool   // the whole task is now complete
	Effect   string // station whose visual effect should play ("" if none)
}

// CompleteTask finishes the open step if it has been open long enough.
func CompleteTask(pt PlayerTasks, station string, tick int64) (PlayerTasks, TaskResult, error) {
	if pt.Active == "" || pt.Active != station {
		return pt, TaskResult{}, ErrNotActive
	}
	ti, si := findStep(station)
	if ti < 0 || !pt.Doable(station) {
		return pt, TaskResult{}, ErrNotDoable
	}
	if tick-pt.ActiveSince < MVPTasks[ti].MinTicks {
		return pt, TaskResult{}, ErrTooFast
	}
	next := pt.clone()
	next.Done[ti][si] = true
	next.Active = ""
	res := TaskResult{TaskDone: next.TaskDone(ti)}
	if res.TaskDone && MVPTasks[ti].Visual {
		res.Effect = station
	}
	return next, res, nil
}

// VoyagePercent is completed sailor tasks / total sailor tasks, floored (R2).
// Saboteurs' fake progress never counts (R8).
func VoyagePercent(tasks map[string]PlayerTasks, roles map[string]Role) int {
	done, sailors := 0, 0
	for id, pt := range tasks {
		if roles[id] != RoleSailor {
			continue
		}
		sailors++
		done += pt.CompletedTasks()
	}
	if sailors == 0 {
		return 0
	}
	return done * 100 / (sailors * len(MVPTasks))
}
