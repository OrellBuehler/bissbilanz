package protocol

import (
	"math"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The SDK builds its message schemas with Zod. This is as much of it as they
// use, raising the same issues.

type issues []*js.Object

type schema func(v any, path []any, out *issues)

type prop struct {
	key    string
	schema schema
}

// maxIssues is where the SDK stops checking the items of an array or a record.
const maxIssues = 10

func parsedType(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case js.Undefined:
		return "undefined"
	case bool:
		return "boolean"
	case float64:
		if math.IsInf(x, 0) {
			return "Infinity"
		}
		return "number"
	case string:
		return "string"
	case []any:
		return "array"
	}
	return "object"
}

func invalidType(out *issues, expected string, v any, path []any) {
	o := js.NewObject("expected", expected, "code", "invalid_type")
	received := parsedType(v)
	if f, ok := v.(float64); ok && math.IsInf(f, -1) {
		received = "-Infinity"
	}
	// Only a number schema names what it got.
	if f, ok := v.(float64); ok && math.IsInf(f, 0) && expected == "number" {
		o.Set("received", received)
	}
	*out = append(*out, o.Set("path", path).Set("message", "Invalid input: expected "+expected+", received "+received))
}

func at(path []any, key any) []any { return append(append([]any{}, path...), key) }

func object(props ...prop) schema {
	return func(v any, path []any, out *issues) {
		o, ok := v.(*js.Object)
		if !ok {
			invalidType(out, "object", v, path)
			return
		}
		for _, p := range props {
			p.schema(o.Get(p.key), at(path, p.key), out)
		}
	}
}

func optional(s schema) schema {
	return func(v any, path []any, out *issues) {
		if !js.IsUndefined(v) {
			s(v, path, out)
		}
	}
}

func str(v any, path []any, out *issues) {
	if _, ok := v.(string); !ok {
		invalidType(out, "string", v, path)
	}
}

func boolean(v any, path []any, out *issues) {
	if _, ok := v.(bool); !ok {
		invalidType(out, "boolean", v, path)
	}
}

func number(v any, path []any, out *issues) {
	if f, ok := v.(float64); !ok || math.IsInf(f, 0) || math.IsNaN(f) {
		invalidType(out, "number", v, path)
	}
}

// anyObject is AssertObjectSchema, which lets arrays through.
func anyObject(v any, path []any, out *issues) {
	switch v.(type) {
	case *js.Object, []any:
		return
	}
	*out = append(*out, js.NewObject("code", "custom", "path", path, "message", "Invalid input"))
}

func unknown(any, []any, *issues) {}

func record(value schema) schema {
	return func(v any, path []any, out *issues) {
		o, ok := v.(*js.Object)
		if !ok {
			invalidType(out, "record", v, path)
			return
		}
		start := len(*out)
		for _, key := range o.Keys() {
			if len(*out)-start >= maxIssues {
				return
			}
			if key != "__proto__" {
				value(o.Get(key), at(path, key), out)
			}
		}
	}
}

func array(item schema) schema {
	return func(v any, path []any, out *issues) {
		list, ok := v.([]any)
		if !ok {
			invalidType(out, "array", v, path)
			return
		}
		start := len(*out)
		for i, x := range list {
			if len(*out)-start >= maxIssues {
				return
			}
			item(x, at(path, float64(i)), out)
		}
	}
}

func oneOf(values ...string) schema {
	return func(v any, path []any, out *issues) {
		quoted := make([]string, len(values))
		list := make([]any, len(values))
		for i, value := range values {
			if v == value {
				return
			}
			quoted[i], list[i] = `"`+value+`"`, value
		}
		message := "Invalid input: expected " + quoted[0]
		if len(values) > 1 {
			message = "Invalid option: expected one of " + strings.Join(quoted, "|")
		}
		*out = append(*out, js.NewObject("code", "invalid_value", "values", list, "path", path, "message", message))
	}
}

func union(options ...schema) schema {
	return func(v any, path []any, out *issues) {
		failed := make([]any, len(options))
		for i, option := range options {
			var found issues
			option(v, []any{}, &found)
			if len(found) == 0 {
				return
			}
			list := make([]any, len(found))
			for k, issue := range found {
				list[k] = issue
			}
			failed[i] = list
		}
		*out = append(*out, js.NewObject("code", "invalid_union", "errors", failed, "path", path, "message", "Invalid input"))
	}
}

func both(a, b schema) schema {
	return func(v any, path []any, out *issues) {
		a(v, path, out)
		b(v, path, out)
	}
}
