package signin

import "testing"

// "ß" and "ﬆ" upper-case to two letters each in JavaScript, so a recovery code
// typed with them is the code the original sees.
func TestPlainCodeUpperCasesAsJavaScriptDoes(t *testing.T) {
	for in, want := range map[string]string{
		"abcd-efgh":  "ABCDEFGH",
		"aß c":       "ASSC",
		"\ufb06 12 ": "ST12",
	} {
		if got := plainCode(in); got != want {
			t.Errorf("plainCode(%q) = %q, want %q", in, got, want)
		}
	}
}
