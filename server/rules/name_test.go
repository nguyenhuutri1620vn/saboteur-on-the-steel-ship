package rules

import (
	"errors"
	"testing"
)

func TestSanitizeName(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"Tri", "Tri"},
		{"  Trí  Nguyễn  ", "Trí Nguyễn"},
		{"a\tb\nc", "a b c"},
		{"bad\x00​name", "badname"},
		{"12345678901234567890", "1234567890123456"},
		{"Nguyễn Hữu Trí Đẹp Trai", "Nguyễn Hữu Trí Đ"},
	}
	for _, c := range cases {
		got, err := SanitizeName(c.in)
		if err != nil || got != c.want {
			t.Errorf("SanitizeName(%q) = %q,%v want %q", c.in, got, err, c.want)
		}
	}
}

func TestSanitizeNameRejectsEmpty(t *testing.T) {
	for _, in := range []string{"", "   ", "\x00​"} {
		if _, err := SanitizeName(in); !errors.Is(err, ErrInvalidName) {
			t.Errorf("SanitizeName(%q) err = %v, want ErrInvalidName", in, err)
		}
	}
}

func TestSanitizeNameTrimsAfterTruncate(t *testing.T) {
	got, err := SanitizeName("123456789012345 X")
	if err != nil || got != "123456789012345" {
		t.Fatalf("got %q,%v", got, err)
	}
}
