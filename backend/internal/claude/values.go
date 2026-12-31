package claude

import (
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// get is value?.key of a parsed JSON value.
func get(value any, key string) any {
	if o, ok := value.(*js.Object); ok && o != nil {
		return o.Get(key)
	}
	return js.Undef
}

func str(value any) string {
	s, _ := value.(string)
	return s
}

// num is the value in arithmetic: null counts as 0, anything that is no number
// as NaN.
func num(value any) float64 {
	switch v := value.(type) {
	case float64:
		return v
	case nil:
		return 0
	}
	return math.NaN()
}

// numOrZero is value ?? 0 in arithmetic.
func numOrZero(value any) float64 {
	if js.IsNullish(value) {
		return 0
	}
	return num(value)
}
