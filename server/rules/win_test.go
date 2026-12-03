package rules

import "testing"

func TestSailorsWinWhenVoyageFull(t *testing.T) {
	if got, ok := CheckWin(WinState{VoyagePercent: 100}); !ok || got != (GameOver{WinnerSailors, ReasonVoyage}) {
		t.Fatalf("got %+v %v", got, ok)
	}
}

func TestNoWinBeforeVoyageFull(t *testing.T) {
	if _, ok := CheckWin(WinState{VoyagePercent: 99}); ok {
		t.Fatal("won at 99%")
	}
}

func TestCrewConditions(t *testing.T) {
	cases := []struct {
		w    WinState
		want GameOver
		ok   bool
	}{
		{WinState{LivingSailors: 5, LivingSaboteurs: 1, CheckCrew: true}, GameOver{}, false},
		{WinState{LivingSailors: 1, LivingSaboteurs: 1, CheckCrew: true}, GameOver{WinnerSaboteurs, ReasonParity}, true},
		{WinState{LivingSailors: 0, LivingSaboteurs: 1, CheckCrew: true}, GameOver{WinnerSaboteurs, ReasonParity}, true},
		{WinState{LivingSailors: 3, LivingSaboteurs: 0, CheckCrew: true}, GameOver{WinnerSailors, ReasonEjected}, true},
		// Without a head-count change (dev 1 vs 1 at start) only the voyage counts.
		{WinState{LivingSailors: 1, LivingSaboteurs: 1}, GameOver{}, false},
		// Voyage wins first.
		{WinState{VoyagePercent: 100, LivingSailors: 1, LivingSaboteurs: 1, CheckCrew: true}, GameOver{WinnerSailors, ReasonVoyage}, true},
	}
	for i, c := range cases {
		if got, ok := CheckWin(c.w); ok != c.ok || got != c.want {
			t.Errorf("case %d: got %+v %v", i, got, ok)
		}
	}
}

func TestBoilerExplosionWins(t *testing.T) {
	if got, ok := CheckWin(WinState{BoilerExploded: true, VoyagePercent: 50}); !ok || got != (GameOver{WinnerSaboteurs, ReasonBoiler}) {
		t.Fatalf("got %+v %v", got, ok)
	}
}
