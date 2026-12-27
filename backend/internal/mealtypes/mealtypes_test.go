package mealtypes

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestParseRename(t *testing.T) {
	vectors.Replay(t, "rename", func(a vectors.Args) (any, error) {
		data, invalid := parseRename(a.Values()[0])
		if invalid != nil {
			return js.NewObject("issues", invalid.Format()), nil
		}
		return js.NewObject("data", data), nil
	})
}
