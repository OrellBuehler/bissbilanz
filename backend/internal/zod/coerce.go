package zod

import (
	"math"
	"strings"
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

// toString is String(v); false where JavaScript throws.
func toString(v any) (string, bool) {
	switch x := v.(type) {
	case nil:
		return "null", true
	case js.Undefined:
		return "undefined", true
	case bool:
		if x {
			return "true", true
		}
		return "false", true
	case float64:
		return js.NumberString(x), true
	case string:
		return x, true
	case []any:
		parts := make([]string, len(x))
		for i, item := range x {
			if js.IsNullish(item) {
				continue
			}
			s, ok := toString(item)
			if !ok {
				return "", false
			}
			parts[i] = s
		}
		return strings.Join(parts, ","), true
	case *js.Object:
		// An own "toString" from JSON hides the method and is not callable.
		return "[object Object]", !x.Has("toString")
	}
	return "", false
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
	s, ok := toString(v)
	if !ok {
		return 0, false
	}
	return js.ParseNumber(s), true
}
