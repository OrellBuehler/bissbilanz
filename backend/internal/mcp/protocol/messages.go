// Package protocol is the message layer of the Model Context Protocol as the
// TypeScript SDK reads it: JSON-RPC messages and the schemas of requests.
package protocol

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Versions are the protocol versions the SDK speaks, newest first.
var Versions = []string{"2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"}

type Kind int

const (
	Request Kind = iota
	Notification
	Response
)

type Message struct {
	Kind Kind
	// ID of a request is a float64 or a string.
	ID     any
	Method string
	// Params is js.Undef without them.
	Params any
}

// requestID is z.union([z.string(), z.number().int()]).
func requestID(v any, path []any, out *issues) {
	switch x := v.(type) {
	case string:
	case float64:
		if !js.IsSafeInteger(x) {
			invalidType(out, "int", v, path)
		}
	default:
		invalidType(out, "string", v, path)
	}
}

func valid(s schema, v any) bool {
	var found issues
	s(v, nil, &found)
	return len(found) == 0
}

// validMeta checks the _meta of params or of a result.
func validMeta(holder *js.Object) bool {
	meta := holder.Get("_meta")
	return js.IsUndefined(meta) || valid(object(
		prop{"progressToken", optional(requestID)},
		prop{"io.modelcontextprotocol/related-task", optional(object(prop{"taskId", str}))},
	), meta)
}

func onlyKeys(o *js.Object, keys ...string) bool {
	n := 0
	for _, key := range keys {
		if o.Has(key) {
			n++
		}
	}
	return n == o.Len()
}

// Parse is JSONRPCMessageSchema.safeParse.
func Parse(v any) (Message, bool) {
	o, ok := v.(*js.Object)
	if !ok || o.Get("jsonrpc") != "2.0" {
		return Message{}, false
	}
	m := Message{ID: o.Get("id"), Params: o.Get("params")}
	method, hasMethod := o.Get("method").(string)
	if hasMethod {
		m.Method = method
		params, isObject := m.Params.(*js.Object)
		if !js.IsUndefined(m.Params) && (!isObject || !validMeta(params)) {
			return Message{}, false
		}
		if onlyKeys(o, "jsonrpc", "id", "method", "params") && valid(requestID, m.ID) {
			return m, true
		}
		m.Kind = Notification
		return m, onlyKeys(o, "jsonrpc", "method", "params")
	}
	m.Kind = Response
	if result, ok := o.Get("result").(*js.Object); ok && onlyKeys(o, "jsonrpc", "id", "result") {
		return m, valid(requestID, m.ID) && validMeta(result)
	}
	failure := object(
		prop{"code", func(v any, path []any, out *issues) {
			if f, ok := v.(float64); !ok || !js.IsSafeInteger(f) {
				invalidType(out, "int", v, path)
			}
		}},
		prop{"message", str},
	)
	return m, onlyKeys(o, "jsonrpc", "id", "error") && (js.IsUndefined(m.ID) || valid(requestID, m.ID)) && valid(failure, o.Get("error"))
}
