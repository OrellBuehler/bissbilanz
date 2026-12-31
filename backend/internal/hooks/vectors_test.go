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
	vectors.Replay(t, "outdated", func(args vectors.Args) (any, error) {
		var client struct{ Platform, Version string }
		var minimum string
		args.Into(&client, &minimum)
		current, _ := parseVersion(client.Version)
		response := updateRequired(client.Platform, current, map[string]string{client.Platform: minimum})
		if response == nil {
			return nil, nil
		}
		header := response.Header
		return []any{response.Status, header.Get("Content-Type"), header.Get("X-Client-Min-Version"), string(response.Body)}, nil
	})
}
