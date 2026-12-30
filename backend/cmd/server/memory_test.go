package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestContainerMemory(t *testing.T) {
	file := filepath.Join(t.TempDir(), "memory")
	for content, want := range map[string]int64{
		"268435456\n": 268435456, "max\n": 0, "9223372036854771712\n": 0, "": 0,
	} {
		if err := os.WriteFile(file, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := containerMemory(file+"-missing", file); got != want {
			t.Errorf("%q: got %d, want %d", content, got, want)
		}
	}
}
