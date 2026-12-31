package chat

import "github.com/OrellBuehler/bissbilanz/backend/internal/js"

// concat is a + b of JavaScript strings, which joins the two halves of a
// surrogate pair that a stream split.
func concat(a, b string) string {
	if len(a) >= 3 && len(b) >= 3 && a[len(a)-3] == 0xED && a[len(a)-2]&0xF0 == 0xA0 &&
		b[0] == 0xED && b[1]&0xF0 == 0xB0 {
		return js.FromUnits(append(js.Units(a), js.Units(b)...))
	}
	return a + b
}

// wellFormedText replaces every lone surrogate half with U+FFFD.
func wellFormedText(text string) string { return js.ValidUTF8(text) }
