package openfoodfacts

import (
	"context"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "lookup", func(args vectors.Args) (any, error) {
		var body string
		args.Into(&body)
		data, err := js.Parse([]byte(body))
		if err != nil {
			return nil, err
		}
		result := parseProduct(context.Background(), data, "1234567890")
		switch {
		case result.product != nil:
			return js.NewObject("status", "found", "product", result.product), nil
		case result.issues != nil:
			return js.NewObject("status", "invalid", "issues", result.issues), nil
		}
		return js.NewObject("status", "not_found"), nil
	})

	vectors.Replay(t, "retryAfter", func(args vectors.Args) (any, error) {
		var value *string
		var now int64
		args.Into(&value, &now)
		if value == nil {
			return nil, nil
		}
		if seconds, ok := ParseRetryAfter(*value, now); ok {
			return seconds, nil
		}
		return nil, nil
	})

	vectors.Replay(t, "labels", func(args vectors.Args) (any, error) {
		var tags []string
		args.Into(&tags)
		return LabelsFromCategoriesTags(tags), nil
	})

	vectors.Replay(t, "drop", func(args vectors.Args) (any, error) {
		return DropPlaceholderZeros(args.Values()[0].(*js.Object)), nil
	})
}
