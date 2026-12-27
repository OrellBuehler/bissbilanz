package hooks

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "affects", func(args vectors.Args) (any, error) {
		var method, path string
		var status int
		args.Into(&method, &path, &status)
		return affectsWidgets(method, path, status), nil
	})
	vectors.Replay(t, "changes", func(args vectors.Args) (any, error) {
		return ChangesWidgetGoals(args.Values()[0]), nil
	})
}
