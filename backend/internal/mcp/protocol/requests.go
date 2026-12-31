package protocol

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

var (
	paginated = optional(object(prop{"cursor", optional(str)}))

	// elicitation is ElicitationCapabilitySchema, whose preprocess turns {}
	// into {form: {}}; both pass alike.
	elicitation = both(
		object(
			prop{"form", optional(both(object(prop{"applyDefaults", optional(boolean)}), record(unknown)))},
			prop{"url", optional(anyObject)},
		),
		record(unknown),
	)

	capabilities = object(
		prop{"experimental", optional(record(anyObject))},
		prop{"sampling", optional(object(prop{"context", optional(anyObject)}, prop{"tools", optional(anyObject)}))},
		prop{"elicitation", optional(elicitation)},
		prop{"roots", optional(object(prop{"listChanged", optional(boolean)}))},
		prop{"tasks", optional(object(
			prop{"list", optional(anyObject)},
			prop{"cancel", optional(anyObject)},
			prop{"requests", optional(object(
				prop{"sampling", optional(object(prop{"createMessage", optional(anyObject)}))},
				prop{"elicitation", optional(object(prop{"create", optional(anyObject)}))},
			))},
		))},
		prop{"extensions", optional(record(anyObject))},
	)

	implementation = object(
		prop{"name", str},
		prop{"title", optional(str)},
		prop{"icons", optional(array(object(
			prop{"src", str},
			prop{"mimeType", optional(str)},
			prop{"sizes", optional(array(str))},
			prop{"theme", optional(oneOf("light", "dark"))},
		)))},
		prop{"version", str},
		prop{"websiteUrl", optional(str)},
		prop{"description", optional(str)},
	)

	// params holds the schema of every method the server handles.
	params = map[string]schema{
		"initialize": object(
			prop{"protocolVersion", str},
			prop{"capabilities", capabilities},
			prop{"clientInfo", implementation},
		),
		"ping":                     optional(object()),
		"tools/list":               paginated,
		"prompts/list":             paginated,
		"resources/list":           paginated,
		"resources/templates/list": paginated,
		"tools/call": object(
			prop{"task", optional(taskMetadata)},
			prop{"name", str},
			prop{"arguments", optional(record(unknown))},
		),
		"resources/read": object(prop{"uri", str}),
		"prompts/get": object(
			prop{"name", str},
			prop{"arguments", optional(record(str))},
		),
		"completion/complete": object(
			prop{"ref", union(
				object(prop{"type", oneOf("ref/prompt")}, prop{"name", str}),
				object(prop{"type", oneOf("ref/resource")}, prop{"uri", str}),
			)},
			prop{"argument", object(prop{"name", str}, prop{"value", str})},
			prop{"context", optional(object(prop{"arguments", optional(record(str))}))},
		),
	}

	taskMetadata = object(prop{"ttl", optional(number)})

	cancelled = object(prop{"requestId", optional(requestID)}, prop{"reason", optional(str)})
)

// Handles reports whether the server has a handler for requests of the method.
func Handles(method string) bool {
	_, ok := params[method]
	return ok
}

func check(s schema, m Message) *zod.Error {
	var found issues
	s(m.Params, []any{"params"}, &found)
	if len(found) == 0 {
		return nil
	}
	return &zod.Error{Issues: found}
}

// Check is the parse of a request by the schema of its method, which Handles.
func Check(m Message) *zod.Error { return check(params[m.Method], m) }

// Cancels is the request a notifications/cancelled names, when the SDK acts on it.
func Cancels(m Message) (any, bool) {
	if m.Method != "notifications/cancelled" || check(cancelled, m) != nil {
		return nil, false
	}
	switch id := m.Params.(*js.Object).Get("requestId").(type) {
	case float64:
		return id, id != 0
	case string:
		return id, id != ""
	}
	return nil, false
}

// IsTask reports whether the request asks for a task, which the server refuses.
func IsTask(m Message) bool {
	o, ok := m.Params.(*js.Object)
	if !ok || !o.Has("task") {
		return false
	}
	var found issues
	taskMetadata(o.Get("task"), nil, &found)
	return len(found) == 0
}

// IsInitialize is isInitializeRequest, on a parsed message or any JSON value.
func IsInitialize(v any) bool {
	o, ok := v.(*js.Object)
	if !ok || o.Get("method") != "initialize" {
		return false
	}
	p, ok := o.Get("params").(*js.Object)
	if !ok || !validMeta(p) {
		return false
	}
	return Check(Message{Method: "initialize", Params: p}) == nil
}
