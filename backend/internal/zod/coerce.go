package zod

import (
	"math"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// truthy is Boolean(v).
func truthy(v any) bool {
	switch x := v.(type) {
	case nil, js.Undefined:
		return false
	case bool:
		return x
	case float64:
		return x != 0 && !math.IsNaN(x)
	case string:
		return x != ""
	}
	return true
}

// toNumber is Number(v); false where JavaScript throws.
func toNumber(v any) (float64, bool) {
	switch x := v.(type) {
	case nil:
		return 0, true
	case js.Undefined:
		return math.NaN(), true
	case bool:
		if x {
			return 1, true
		}
		return 0, true
	case float64:
		return x, true
	case string:
		return js.ParseNumber(x), true
	case time.Time:
		return js.Millis(x), true
	}
	s, ok := js.ToString(v)
	if !ok {
		return 0, false
	}
	return js.ParseNumber(s), true
}
