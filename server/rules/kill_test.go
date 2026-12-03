package rules

import "testing"

func okKill() KillCheck {
	return KillCheck{
		KillerRole: RoleSaboteur, TargetRole: RoleSailor,
		Tick: 1000, NextKillTick: 1000, Distance: 1.2, SameLevel: true, LineOfSight: true,
	}
}

func TestCanKill(t *testing.T) {
	if err := CanKill(okKill()); err != nil {
		t.Fatalf("valid kill rejected: %v", err)
	}
	cases := map[string]struct {
		mod  func(*KillCheck)
		want error
	}{
		"sailor killer":    {func(c *KillCheck) { c.KillerRole = RoleSailor }, ErrNotSaboteur},
		"dead killer":      {func(c *KillCheck) { c.KillerDead = true }, ErrNotSaboteur},
		"saboteur target":  {func(c *KillCheck) { c.TargetRole = RoleSaboteur }, ErrBadTarget},
		"dead target":      {func(c *KillCheck) { c.TargetDead = true }, ErrBadTarget},
		"cooldown":         {func(c *KillCheck) { c.Tick = 999 }, ErrKillCooldown},
		"too far":          {func(c *KillCheck) { c.Distance = 1.6 }, ErrOutOfRange},
		"other level":      {func(c *KillCheck) { c.SameLevel = false }, ErrOutOfRange},
		"through a wall":   {func(c *KillCheck) { c.LineOfSight = false }, ErrOutOfRange},
		"during a meeting": {func(c *KillCheck) { c.MeetingActive = true }, ErrMeetingActive},
	}
	for name, tc := range cases {
		c := okKill()
		tc.mod(&c)
		if err := CanKill(c); err != tc.want {
			t.Errorf("%s: got %v, want %v", name, err, tc.want)
		}
	}
}

func TestLiving(t *testing.T) {
	roles := map[string]Role{"a": RoleSaboteur, "b": RoleSailor, "c": RoleSailor}
	if s, b := Living(roles, map[string]bool{"c": true}); s != 1 || b != 1 {
		t.Fatalf("got %d sailors %d saboteurs", s, b)
	}
}
