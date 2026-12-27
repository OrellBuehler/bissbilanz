package labels

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "normalize", func(args vectors.Args) (any, error) {
		var raw string
		args.Into(&raw)
		label := Normalize(raw)
		return vectors.OrNull(label, label != ""), nil
	})
	vectors.Replay(t, "all", func(args vectors.Args) (any, error) {
		var raw []string
		args.Into(&raw)
		return NormalizeAll(raw), nil
	})
}
