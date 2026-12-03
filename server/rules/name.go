package rules

import (
	"errors"
	"strings"
	"unicode"
)

// ErrInvalidName is returned when a display name is empty after sanitizing.
var ErrInvalidName = errors.New("invalid name")

// SanitizeName trims the name, turns any whitespace run into one space, drops control
// and invisible format characters, and caps it at MaxNameRunes runes.
func SanitizeName(raw string) (string, error) {
	var sb strings.Builder
	space := false
	for _, r := range raw {
		switch {
		case unicode.IsSpace(r):
			space = true
		case unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || !unicode.IsPrint(r):
			// dropped
		default:
			if space && sb.Len() > 0 {
				sb.WriteRune(' ')
			}
			space = false
			sb.WriteRune(r)
		}
	}
	name := truncateRunes(sb.String(), MaxNameRunes)
	if name == "" {
		return "", ErrInvalidName
	}
	return name, nil
}

func truncateRunes(s string, n int) string {
	runes := []rune(s)
	if len(runes) > n {
		runes = runes[:n]
	}
	return strings.TrimSpace(string(runes))
}
