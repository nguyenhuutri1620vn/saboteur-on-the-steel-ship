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
