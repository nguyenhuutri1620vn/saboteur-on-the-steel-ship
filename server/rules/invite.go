package rules

import "strings"

// NewInviteCode builds a random invite code. intn must return a value in [0, n).
func NewInviteCode(intn func(n int) int) string {
	b := make([]byte, InviteCodeLength)
	for i := range b {
		b[i] = InviteAlphabet[intn(len(InviteAlphabet))]
	}
	return string(b)
}

// NormalizeInviteCode upper-cases the input and drops spaces and dashes. It reports
// false unless the result is exactly InviteCodeLength characters from InviteAlphabet.
func NormalizeInviteCode(raw string) (string, bool) {
	var sb strings.Builder
	for _, r := range strings.ToUpper(raw) {
		if r == ' ' || r == '-' || r == '\t' {
			continue
		}
		if !strings.ContainsRune(InviteAlphabet, r) {
			return "", false
		}
		sb.WriteRune(r)
	}
	if sb.Len() != InviteCodeLength {
		return "", false
	}
	return sb.String(), true
}
