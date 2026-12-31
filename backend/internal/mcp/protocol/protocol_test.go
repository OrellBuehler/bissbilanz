package protocol

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "messages", func(a vectors.Args) (any, error) {
		m, ok := Parse(a.Values()[0])
		if !ok {
			return nil, nil
		}
		return []string{"request", "notification", "response"}[m.Kind], nil
	})
	vectors.Replay(t, "requests", func(a vectors.Args) (any, error) {
		raw := a.Values()[0]
		m, ok := Parse(raw)
		if !ok {
			t.Fatalf("%s did not parse", js.Stringify(raw))
		}
		var message any
		if err := Check(m); err != nil {
			message = err.Message()
		}
		return js.NewObject("error", message, "task", IsTask(m), "initialize", IsInitialize(raw)), nil
	})
	vectors.Replay(t, "cancelled", func(a vectors.Args) (any, error) {
		m, ok := Parse(a.Values()[0])
		if !ok {
			return nil, nil
		}
		id, ok := Cancels(m)
		if !ok {
			return nil, nil
		}
		return id, nil
	})
}
