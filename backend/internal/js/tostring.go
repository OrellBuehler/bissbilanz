package js

import "strings"

// ToString is String(v) of a JSON value; false where JavaScript throws.
func ToString(v any) (string, bool) {
	switch x := v.(type) {
	case nil:
		return "null", true
	case Undefined:
		return "undefined", true
	case bool:
		if x {
			return "true", true
		}
		return "false", true
	case float64:
		return NumberString(x), true
	case string:
		return x, true
	case []any:
		parts := make([]string, len(x))
		for i, item := range x {
			if IsNullish(item) {
				continue
			}
			s, ok := ToString(item)
			if !ok {
				return "", false
			}
			parts[i] = s
		}
		return strings.Join(parts, ","), true
	case *Object:
		// An own "toString" from JSON hides the method and is not callable.
		return "[object Object]", !x.Has("toString")
	}
	return "", false
}
