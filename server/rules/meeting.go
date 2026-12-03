package rules

import "errors"

// Meeting phases (RAW_REQUIREMENT §9, R9). Discussion happens on Discord in the MVP,
// so discussion and voting share one phase with the vote buttons visible throughout.
type MeetingPhase string

const (
	PhaseSummary MeetingPhase = "summary"
	PhaseVoting  MeetingPhase = "voting"
	PhaseResult  MeetingPhase = "result"
)

// Meeting timings in ticks (20 Hz): summary 5 s, discussion 60 s + voting 30 s, result 6 s.
const (
	SummaryTicks = 5 * 20
	VotingTicks  = 90 * 20
	ResultTicks  = 6 * 20
	// SkipVote is the vote target meaning "skip".
	SkipVote = -1
	// ReportRange is how close a player must be to a body to report it (metres).
	ReportRange = 3.0
	// BellsPerPlayer is fixed for the MVP (R12).
	BellsPerPlayer = 1
)

// Meeting reasons.
const (
	ReasonBody = "body"
	ReasonBell = "bell"
)

// Meeting errors.
var (
	ErrNotVoting     = errors.New("not in the voting phase")
	ErrCannotVote    = errors.New("dead players cannot vote")
	ErrAlreadyVoted  = errors.New("already voted")
	ErrBadVoteTarget = errors.New("vote target is not a living player")
)

// Meeting is one emergency meeting. Votes map a voter's user id to a slot or SkipVote.
type Meeting struct {
	Phase      MeetingPhase
	PhaseEnds  int64 // tick the current phase ends
	CallerSlot int
	Reason     string
	BodySlot   int // reported body, -1 for the bell
	Votes      map[string]int
	Result     VoteResult
}

// VoteResult is the outcome shown in the result phase.
type VoteResult struct {
	Ejected int         // slot thrown overboard, or -1
	Counts  map[int]int // votes per slot
	Skip    int
}

// NewMeeting opens a meeting in the summary phase.
func NewMeeting(callerSlot int, reason string, bodySlot int, tick int64) Meeting {
	return Meeting{
		Phase: PhaseSummary, PhaseEnds: tick + SummaryTicks,
		CallerSlot: callerSlot, Reason: reason, BodySlot: bodySlot,
		Votes: map[string]int{},
	}
}

// CastVote records one vote. alive maps living slots; target is a slot or SkipVote.
func CastVote(m Meeting, voter string, voterAlive bool, target int, aliveSlots map[int]bool) (Meeting, error) {
	switch {
	case m.Phase != PhaseVoting:
		return m, ErrNotVoting
	case !voterAlive:
		return m, ErrCannotVote
	case target != SkipVote && !aliveSlots[target]:
		return m, ErrBadVoteTarget
	}
	if _, ok := m.Votes[voter]; ok {
		return m, ErrAlreadyVoted
	}
	votes := make(map[string]int, len(m.Votes)+1)
	for k, v := range m.Votes {
		votes[k] = v
	}
	votes[voter] = target
	m.Votes = votes
	return m, nil
}

// Tally counts votes: the single highest slot is ejected; a tie at the top, or Skip
// with at least as many votes, ejects nobody (§9 step 5).
func Tally(votes map[string]int) VoteResult {
	r := VoteResult{Ejected: -1, Counts: map[int]int{}}
	for _, t := range votes {
		if t == SkipVote {
			r.Skip++
		} else {
			r.Counts[t]++
		}
	}
	best, bestN, tie := -1, 0, false
	for slot, n := range r.Counts {
		switch {
		case n > bestN:
			best, bestN, tie = slot, n, false
		case n == bestN:
			tie = true
		}
	}
	if best >= 0 && !tie && bestN > r.Skip {
		r.Ejected = best
	}
	return r
}

// MeetingStep is what AdvanceMeeting decided this tick.
type MeetingStep int

const (
	StepNone   MeetingStep = iota
	StepVoting             // summary → voting
	StepResult             // voting → result (Result is filled)
	StepEnded              // result over: the voyage resumes
)

// AdvanceMeeting moves the meeting along on time, or ends voting early once all
// living players have voted.
func AdvanceMeeting(m Meeting, tick int64, livingVoters int) (Meeting, MeetingStep) {
	switch m.Phase {
	case PhaseSummary:
		if tick >= m.PhaseEnds {
			m.Phase, m.PhaseEnds = PhaseVoting, tick+VotingTicks
			return m, StepVoting
		}
	case PhaseVoting:
		if tick >= m.PhaseEnds || len(m.Votes) >= livingVoters {
			m.Phase, m.PhaseEnds = PhaseResult, tick+ResultTicks
			m.Result = Tally(m.Votes)
			return m, StepResult
		}
	case PhaseResult:
		if tick >= m.PhaseEnds {
			return m, StepEnded
		}
	}
	return m, StepNone
}
