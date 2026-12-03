package rules

import (
	"math/rand"
	"strings"
	"testing"
)

func TestNewInviteCodeUsesAlphabetAndLength(t *testing.T) {
	r := rand.New(rand.NewSource(1))
	for i := 0; i < 200; i++ {
		code := NewInviteCode(r.Intn)
		if len(code) != InviteCodeLength {
			t.Fatalf("len(%q) = %d", code, len(code))
		}
		for _, c := range code {
			if !strings.ContainsRune(InviteAlphabet, c) {
				t.Fatalf("code %q has %q outside alphabet", code, c)
			}
		}
	}
}

func TestInviteAlphabetHasNoAmbiguousChars(t *testing.T) {
	if strings.ContainsAny(InviteAlphabet, "IO01") {
		t.Fatal("alphabet must not contain I, O, 0 or 1")
	}
}

// Shared vectors: client/src/shared/inviteCode.test.ts uses the same table.
func TestNormalizeInviteCode(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"ABC234", "ABC234", true},
		{"abc234", "ABC234", true},
		{" ab c-234 ", "ABC234", true},
		{"ABC23", "", false},
		{"ABC2345", "", false},
		{"ABCD10", "", false},
		{"ABCDEO", "", false},
		{"", "", false},
		{"ÁBC234", "", false},
	}
	for _, c := range cases {
		got, ok := NormalizeInviteCode(c.in)
		if got != c.want || ok != c.ok {
			t.Errorf("NormalizeInviteCode(%q) = %q,%v want %q,%v", c.in, got, ok, c.want, c.ok)
		}
	}
}
