package rules

import (
	"math/rand"
	"testing"
)

func count(roles map[string]Role, r Role) int {
	n := 0
	for _, v := range roles {
		if v == r {
			n++
		}
	}
	return n
}

var six = []string{"a", "b", "c", "d", "e", "f"}

func TestAssignRolesExactCount(t *testing.T) {
	rng := rand.New(rand.NewSource(3))
	for i := 0; i < 50; i++ {
		roles := AssignRoles(six, 1, "", rng.Intn)
		if len(roles) != 6 || count(roles, RoleSaboteur) != 1 || count(roles, RoleSailor) != 5 {
			t.Fatalf("roles = %v", roles)
		}
	}
}

func TestAssignRolesIsRandomAcrossPlayers(t *testing.T) {
	rng := rand.New(rand.NewSource(9))
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		for id, r := range AssignRoles(six, 1, "", rng.Intn) {
			if r == RoleSaboteur {
				seen[id] = true
			}
		}
	}
	if len(seen) != 6 {
		t.Fatalf("only %v were ever saboteur", seen)
	}
}

func TestAssignRolesAlwaysLeavesASailor(t *testing.T) {
	roles := AssignRoles([]string{"a", "b"}, 5, "", rand.New(rand.NewSource(1)).Intn)
	if count(roles, RoleSaboteur) != 1 {
		t.Fatalf("roles = %v", roles)
	}
}

func TestAssignRolesForced(t *testing.T) {
	for i := 0; i < 20; i++ {
		roles := AssignRoles(six, 1, "d", rand.New(rand.NewSource(int64(i))).Intn)
		if roles["d"] != RoleSaboteur || count(roles, RoleSaboteur) != 1 {
			t.Fatalf("roles = %v", roles)
		}
	}
	// Unknown forced id is ignored.
	if roles := AssignRoles(six, 1, "zzz", rand.New(rand.NewSource(1)).Intn); count(roles, RoleSaboteur) != 1 {
		t.Fatalf("roles = %v", roles)
	}
}

func TestTeammates(t *testing.T) {
	roles := map[string]Role{"a": RoleSaboteur, "b": RoleSaboteur, "c": RoleSailor}
	if got := Teammates(roles, "a"); len(got) != 1 || got[0] != "b" {
		t.Fatalf("got %v", got)
	}
	if got := Teammates(roles, "c"); got == nil || len(got) != 0 {
		t.Fatalf("sailor got %v (must be an empty, non-nil list)", got)
	}
}
