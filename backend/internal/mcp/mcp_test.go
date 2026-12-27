package mcp

import (
	"slices"
	"testing"
)

func TestMissingTools(t *testing.T) {
	missing := Missing()
	t.Logf("tools without a handler (%d of %d): %v", len(missing), len(Names()), missing)
	for _, name := range []string{"log_weight", "get_weight", "update_weight", "delete_weight"} {
		if slices.Contains(missing, name) {
			t.Errorf("%s has no handler", name)
		}
	}
}
