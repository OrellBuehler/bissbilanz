package mcp

import (
	"context"
	"slices"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp/protocol"
)

const (
	methodNotFound = -32601
	invalidParams  = -32602
	internalCode   = -32603
)

// mcpError is the message of a new McpError(code, message).
func mcpError(code int, message string) string {
	return "MCP error " + strconv.Itoa(code) + ": " + message
}

// Answer is how a request gets its response.
type Answer struct {
	// Response is nil while Run has to make it.
	Response *js.Object
	// Order sorts the ready responses of one batch as the SDK sends them: the
	// steps it takes until a response is out. 0 goes out before anything is
	// cancelled, 1 is for what the protocol refuses before any handler.
	Order int
	Run   func() *js.Object
}

func result(id, value any) *js.Object {
	return js.NewObject("result", value, "jsonrpc", "2.0", "id", id)
}

func rpcError(id any, code int, message string) *js.Object {
	return js.NewObject("jsonrpc", "2.0", "id", id, "error", js.NewObject("code", float64(code), "message", message))
}

// Prepare takes a request as far as it goes without a handler.
func Prepare(ctx context.Context, userID string, m protocol.Message) Answer {
	id := m.ID
	ready := func(order int, value any) Answer { return Answer{Response: result(id, value), Order: order} }
	refuse := func(order, code int, message string) Answer {
		return Answer{Response: rpcError(id, code, message), Order: order}
	}
	invalid := func(order int, message string) Answer {
		return refuse(order, invalidParams, mcpError(invalidParams, message))
	}
	if !protocol.Handles(m.Method) {
		return refuse(0, methodNotFound, "Method not found")
	}
	if protocol.IsTask(m) {
		return refuse(1, internalCode, "Server does not support task creation (required for "+m.Method+")")
	}
	if err := protocol.Check(m); err != nil {
		return refuse(1, internalCode, err.Message())
	}
	params, _ := m.Params.(*js.Object)
	switch m.Method {
	case "initialize":
		return ready(2, initialize(params.Get("protocolVersion").(string)))
	case "ping":
		return ready(2, js.NewObject())
	case "tools/list":
		return ready(2, definition("tools"))
	case "prompts/list":
		return ready(2, definition("prompts"))
	case "resources/list":
		return ready(2, definition("resources"))
	case "resources/templates/list":
		return ready(2, definition("resourceTemplates"))
	case "tools/call":
		args := params.Get("arguments")
		if o, ok := args.(*js.Object); ok && o.Has("__proto__") {
			o = o.Clone()
			o.Delete("__proto__")
			args = o
		}
		value, order, call := prepareCall(ctx, userID, params.Get("name").(string), args)
		if call == nil {
			return ready(order, value)
		}
		return Answer{Run: func() *js.Object { return result(id, call()) }}
	case "prompts/get":
		value, order, message := prompt(params.Get("name").(string), params.Get("arguments"))
		if message != "" {
			return invalid(order, message)
		}
		return ready(order, value)
	case "completion/complete":
		value, message := complete(params)
		if message != "" {
			return invalid(3, message)
		}
		return ready(3, value)
	default: // resources/read
		return prepareRead(ctx, userID, id, params.Get("uri").(string))
	}
}

func initialize(requested string) *js.Object {
	out := definition("initialize").Clone()
	if !slices.Contains(protocol.Versions, requested) {
		requested = protocol.Versions[0]
	}
	return out.Set("protocolVersion", requested)
}

func completion(values []any) *js.Object {
	return js.NewObject("completion", js.NewObject("values", values, "total", float64(len(values)), "hasMore", false))
}

func noCompletion() *js.Object {
	return js.NewObject("completion", js.NewObject("values", []any{}, "hasMore", false))
}

// complete answers completion/complete, or with the message of its McpError.
func complete(params *js.Object) (*js.Object, string) {
	ref := params.Get("ref").(*js.Object)
	argument := params.Get("argument").(*js.Object)
	if ref.Get("type") == "ref/resource" {
		uri := ref.Get("uri").(string)
		for _, r := range resources {
			if r.uri == uri {
				return noCompletion(), ""
			}
		}
		if isInherited(uri) {
			return noCompletion(), ""
		}
		return nil, "Resource template " + uri + " not found"
	}
	name := ref.Get("name").(string)
	if listed("prompts", name) == nil {
		if isInherited(name) {
			return nil, "Prompt " + name + " disabled"
		}
		return nil, "Prompt " + name + " not found"
	}
	// Only the meal type of log_meal has suggestions.
	if name != "log_meal" || argument.Get("name") != "mealType" {
		return noCompletion(), ""
	}
	typed := js.ToLower(argument.Get("value").(string))
	values := []any{}
	for _, mealType := range mealTypes {
		if strings.HasPrefix(js.ToLower(mealType), typed) {
			values = append(values, mealType)
		}
	}
	return completion(values), ""
}
