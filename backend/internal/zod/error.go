package zod

import (
	"math"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type continuation int8

const (
	// unset aborts like stops, except for checks with a "when" condition.
	unset continuation = iota
	carriesOn
	stops
)

// issue is a raw issue: o holds the properties the finished one keeps, in order.
type issue struct {
	o     *js.Object
	input any
	cont  continuation
	// error of what raised the issue, and of the schema a check belongs to
	error, stamp *string
}

func newIssue(n *node, input any, pairs ...any) *issue {
	return &issue{o: js.NewObject(pairs...), input: input, error: &n.error}
}

func (i *issue) code() string { return text(i.o, "code") }

func (i *issue) prefix(key any) {
	path, _ := i.o.Get("path").([]any)
	i.o.Set("path", append([]any{key}, path...))
}

func (i *issue) finalize() *js.Object {
	message := text(i.o, "message")
	if message == "" && i.error != nil {
		message = *i.error
	}
	if message == "" && i.stamp != nil {
		message = *i.stamp
	}
	if message == "" {
		message = locale(i.o, i.input)
	}
	full := i.o.Clone()
	if !full.Has("path") {
		full.Set("path", []any{})
	}
	return full.Set("message", message)
}

// Error is a ZodError. Each issue is the finished issue object, keys in Zod's order.
type Error struct {
	Issues []*js.Object
}

func (e *Error) Error() string { return e.Message() }

// Message is error.message: JSON.stringify(issues, null, 2).
func (e *Error) Message() string {
	issues := make([]any, len(e.Issues))
	for i, iss := range e.Issues {
		issues[i] = iss
	}
	var b strings.Builder
	indented(&b, issues, "")
	return b.String()
}

func indented(b *strings.Builder, v any, indent string) {
	inner := indent + "  "
	switch x := v.(type) {
	case []any:
		if len(x) == 0 {
			b.WriteString("[]")
			return
		}
		b.WriteByte('[')
		for i, item := range x {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString("\n" + inner)
			if js.IsUndefined(item) {
				item = nil
			}
			indented(b, item, inner)
		}
		b.WriteString("\n" + indent + "]")
	case *js.Object:
		wrote := false
		b.WriteByte('{')
		x.Each(func(key string, item any) {
			if js.IsUndefined(item) {
				return
			}
			if wrote {
				b.WriteByte(',')
			}
			wrote = true
			b.WriteString("\n" + inner)
			b.Write(js.Stringify(key))
			b.WriteString(": ")
			indented(b, item, inner)
		})
		if wrote {
			b.WriteString("\n" + indent)
		}
		b.WriteByte('}')
	default:
		b.Write(js.Stringify(v))
	}
}

func pathOf(iss *js.Object) []any {
	path, _ := iss.Get("path").([]any)
	return path
}

func segment(v any) string {
	s, _ := toString(v)
	return s
}

// Format is error.format().
func (e *Error) Format() *js.Object {
	root := js.NewObject("_errors", []any{})
	push := func(node *js.Object, message any) {
		list, _ := node.Get("_errors").([]any)
		node.Set("_errors", append(list, message))
	}
	var process func(issues []any, prefix []any)
	process = func(issues []any, prefix []any) {
		for _, item := range issues {
			iss := item.(*js.Object)
			full := append(append([]any{}, prefix...), pathOf(iss)...)
			errors, _ := iss.Get("errors").([]any)
			switch code := text(iss, "code"); {
			case code == "invalid_union" && len(errors) > 0:
				for _, nested := range errors {
					process(nested.([]any), full)
				}
			case code == "invalid_key" || code == "invalid_element":
				process(list(iss, "issues"), full)
			case len(full) == 0:
				push(root, iss.Get("message"))
			default:
				current := root
				for i, el := range full {
					terminal := i == len(full)-1
					key := segment(el)
					if key != "_errors" {
						next, ok := current.Get(key).(*js.Object)
						if !ok {
							next = js.NewObject("_errors", []any{})
							current.Set(key, next)
						}
						if terminal {
							push(next, iss.Get("message"))
						}
						current = next
					} else if terminal {
						push(current, iss.Get("message"))
					}
				}
			}
		}
	}
	issues := make([]any, len(e.Issues))
	for i, iss := range e.Issues {
		issues[i] = iss
	}
	process(issues, nil)
	return root
}

// Flatten is z.flattenError(error).
func (e *Error) Flatten() *js.Object {
	form, fields := []any{}, js.NewObject()
	for _, iss := range e.Issues {
		if path := pathOf(iss); len(path) > 0 {
			key := segment(path[0])
			list, _ := fields.Get(key).([]any)
			fields.Set(key, append(list, iss.Get("message")))
		} else {
			form = append(form, iss.Get("message"))
		}
	}
	return js.NewObject("formErrors", form, "fieldErrors", fields)
}

// MCPMessage is the text the MCP SDK puts into an "Input validation error".
func (e *Error) MCPMessage() string {
	lines := make([]string, len(e.Issues))
	for i, iss := range e.Issues {
		lines[i] = text(iss, "message")
		path := pathOf(iss)
		if len(path) == 0 {
			continue
		}
		var at strings.Builder
		for j, seg := range path {
			switch _, number := seg.(float64); {
			case j == 0:
				at.WriteString(segment(seg))
			case number:
				at.WriteString("[" + segment(seg) + "]")
			default:
				// An empty accumulator is still joined with a dot, as reduce does.
				at.WriteString("." + segment(seg))
			}
		}
		lines[i] += " at " + at.String()
	}
	return strings.Join(lines, "\n")
}

func parsedType(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case js.Undefined:
		return "undefined"
	case bool:
		return "boolean"
	case float64:
		switch {
		case math.IsNaN(x):
			return "NaN"
		case math.IsInf(x, 0):
			return js.NumberString(x)
		}
		return "number"
	case string:
		return "string"
	case []any:
		return "array"
	case time.Time:
		return "Date"
	}
	return "object"
}

func primitive(v any) string {
	if s, ok := v.(string); ok {
		return `"` + s + `"`
	}
	return segment(v)
}

func joined(values []any, separator string) string {
	out := make([]string, len(values))
	for i, v := range values {
		out[i] = primitive(v)
	}
	return strings.Join(out, separator)
}

var formatNames = map[string]string{
	"url": "URL", "uuid": "UUID", "guid": "GUID", "email": "email address",
	"datetime": "ISO datetime", "date": "ISO date",
}

var units = map[string]string{"string": "characters", "array": "items"}

// locale is the message of zod/v4/locales/en.js.
func locale(o *js.Object, input any) string {
	number := func(key string) string {
		f, _ := o.Get(key).(float64)
		return js.NumberString(f)
	}
	switch text(o, "code") {
	case "invalid_type":
		return "Invalid input: expected " + text(o, "expected") + ", received " + parsedType(input)
	case "invalid_value":
		values := list(o, "values")
		if len(values) == 1 {
			return "Invalid input: expected " + primitive(values[0])
		}
		return "Invalid option: expected one of " + joined(values, "|")
	case "too_big", "too_small":
		lead, bound, adj := "Too big", "maximum", "<"
		if text(o, "code") == "too_small" {
			lead, bound, adj = "Too small", "minimum", ">"
		}
		if flag(o, "exact") {
			adj = "exactly "
		} else if flag(o, "inclusive") {
			adj += "="
		}
		origin := text(o, "origin")
		if unit, ok := units[origin]; ok {
			return lead + ": expected " + origin + " to have " + adj + number(bound) + " " + unit
		}
		return lead + ": expected " + origin + " to be " + adj + number(bound)
	case "invalid_format":
		format := text(o, "format")
		if format == "regex" {
			return "Invalid string: must match pattern " + text(o, "pattern")
		}
		if name, ok := formatNames[format]; ok {
			return "Invalid " + name
		}
		return "Invalid " + format
	case "not_multiple_of":
		return "Invalid number: must be a multiple of " + number("divisor")
	case "unrecognized_keys":
		keys := list(o, "keys")
		plural := ""
		if len(keys) > 1 {
			plural = "s"
		}
		return "Unrecognized key" + plural + ": " + joined(keys, ", ")
	case "invalid_key":
		return "Invalid key in " + text(o, "origin")
	case "invalid_union":
		if options := list(o, "options"); len(options) > 0 {
			quoted := make([]string, len(options))
			for i, v := range options {
				quoted[i] = "'" + segment(v) + "'"
			}
			return "Invalid discriminator value. Expected " + strings.Join(quoted, " | ")
		}
	}
	return "Invalid input"
}
