package rules

import "testing"

func TestTally(t *testing.T) {
	cases := []struct {
		votes map[string]int
		want  int
	}{
		{map[string]int{"a": 2, "b": 2, "c": 3}, 2},
		{map[string]int{"a": 2, "b": 3}, -1},                       // tie
		{map[string]int{"a": 2, "b": SkipVote}, -1},                // skip ties the top
		{map[string]int{"a": 2, "b": 2, "c": SkipVote}, 2},         // top beats skip
		{map[string]int{"a": SkipVote, "b": SkipVote, "c": 1}, -1}, // skip wins
		{map[string]int{}, -1},
	}
	for i, c := range cases {
		if got := Tally(c.votes).Ejected; got != c.want {
			t.Errorf("case %d: ejected %d, want %d", i, got, c.want)
		}
	}
	r := Tally(map[string]int{"a": 2, "b": 2, "c": SkipVote})
	if r.Counts[2] != 2 || r.Skip != 1 {
		t.Fatalf("counts %+v", r)
	}
}

func TestCastVote(t *testing.T) {
	alive := map[int]bool{0: true, 1: true}
	m := NewMeeting(0, ReasonBell, -1, 100)
	if _, err := CastVote(m, "u1", true, 1, alive); err != ErrNotVoting {
		t.Fatalf("vote in summary: %v", err)
	}
	m, _ = AdvanceMeeting(m, 100+SummaryTicks, 2)
	if m.Phase != PhaseVoting {
		t.Fatal("not voting")
	}
	if _, err := CastVote(m, "u3", false, 1, alive); err != ErrCannotVote {
		t.Fatalf("ghost vote: %v", err)
	}
	if _, err := CastVote(m, "u1", true, 5, alive); err != ErrBadVoteTarget {
		t.Fatalf("dead target: %v", err)
	}
	m2, err := CastVote(m, "u1", true, 1, alive)
	if err != nil || len(m.Votes) != 0 {
		t.Fatalf("vote failed or mutated input: %v", err)
	}
	if _, err := CastVote(m2, "u1", true, SkipVote, alive); err != ErrAlreadyVoted {
		t.Fatalf("double vote: %v", err)
	}
}

func TestAdvanceMeetingPhases(t *testing.T) {
	m := NewMeeting(1, ReasonBody, 0, 0)
	if _, step := AdvanceMeeting(m, SummaryTicks-1, 2); step != StepNone {
		t.Fatal("summary ended early")
	}
	m, step := AdvanceMeeting(m, SummaryTicks, 2)
	if step != StepVoting {
		t.Fatal("no voting")
	}
	alive := map[int]bool{0: true, 1: true}
	m, _ = CastVote(m, "u1", true, 0, alive)
	if _, step = AdvanceMeeting(m, SummaryTicks+1, 2); step != StepNone {
		t.Fatal("ended before everyone voted")
	}
	m, _ = CastVote(m, "u2", true, 0, alive)
	m, step = AdvanceMeeting(m, SummaryTicks+2, 2)
	if step != StepResult || m.Result.Ejected != 0 {
		t.Fatalf("result %+v", m.Result)
	}
	if _, step = AdvanceMeeting(m, SummaryTicks+2+ResultTicks, 2); step != StepEnded {
		t.Fatal("did not end")
	}
	// Timeout with no votes: nobody ejected.
	m = NewMeeting(1, ReasonBell, -1, 0)
	m, _ = AdvanceMeeting(m, SummaryTicks, 3)
	if m, step = AdvanceMeeting(m, SummaryTicks+VotingTicks, 3); step != StepResult || m.Result.Ejected != -1 {
		t.Fatalf("timeout result %+v", m.Result)
	}
}
