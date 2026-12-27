package contract

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestAITaskKinds(t *testing.T) {
	vectors.Replay(t, "processor", func(a vectors.Args) (any, error) {
		var kind string
		a.Into(&kind)
		return LegacyAITaskProcessor(kind), nil
	})
	vectors.Replay(t, "processedBy", func(a vectors.Args) (any, error) {
		var kind *string
		a.Into(&kind)
		return LegacyProcessedBy(kind), nil
	})
}
