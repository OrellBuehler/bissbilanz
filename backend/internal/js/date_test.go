package js

import "testing"

// Answers of Date.parse in Bun, which vectors.json does not hold.
func TestWholeNumberDates(t *testing.T) {
	for text, want := range map[string]string{
		"0": "2000-01-01", "000": "2000-01-01", "2": "2001-02-01", "-5": "2001-05-01", "+40": "2040-01-01",
		"012": "2001-12-01", " 12 ": "2001-12-01", "13": "", "-13": "", "31": "", "32": "2032-01-01",
		"49": "2049-01-01", "50": "1950-01-01", "99": "1999-01-01", "-100": "0100-01-01", "00100": "0100-01-01",
		"999": "0999-01-01", "00002026": "2026-01-01", "999999": "", "99999999999999999999": "",
	} {
		got := ""
		if at, ok := ParseDate(text); ok {
			got = ISOString(at)[:10]
		}
		if got != want {
			t.Errorf("%q: got %q, want %q", text, got, want)
		}
	}
}
