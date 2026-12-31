package foods_test

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestCursor(t *testing.T) {
	vectors.Replay(t, "decodeFoodCursor", func(args vectors.Args) (any, error) {
		var text string
		args.Into(&text)
		cursor, ok := foods.DecodeCursor(text)
		return vectors.OrNull(cursor, ok), nil
	})
	vectors.Replay(t, "encodeFoodCursor", func(args vectors.Args) (any, error) {
		var cursor foods.Cursor
		args.Into(&cursor)
		return foods.EncodeCursor(cursor), nil
	})
}
