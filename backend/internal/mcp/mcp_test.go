package mcp

import "testing"

func TestEveryListedToolHasAHandler(t *testing.T) {
	if missing := Missing(); len(missing) > 0 {
		t.Errorf("tools without a handler (%d of %d): %v", len(missing), len(Names()), missing)
	}
}
