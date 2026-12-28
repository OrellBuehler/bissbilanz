package chat

import (
	"context"
	"errors"
	"slices"
	"strconv"
	"strings"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/chat/actions"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// normalizeSchema inlines the root level definitions of an MCP input schema and
// drops $schema, as the MCP surface snapshot does.
func normalizeSchema(schema *js.Object) (any, error) {
	definitions := object(schema.Get("definitions"))
	var walk func(node any, depth int) (any, error)
	walk = func(node any, depth int) (any, error) {
		if depth > 32 {
			return nil, errors.New("recursive MCP schema definition")
		}
		var err error
		switch v := node.(type) {
		case []any:
			out := make([]any, len(v))
			for i, item := range v {
				if out[i], err = walk(item, depth+1); err != nil {
					return nil, err
				}
			}
			return out, nil
		case *js.Object:
			if ref, ok := v.Get("$ref").(string); ok && strings.HasPrefix(ref, "#/definitions/") {
				return walk(definitions.Get(strings.TrimPrefix(ref, "#/definitions/")), depth+1)
			}
			out := js.NewObject()
			for _, key := range v.Keys() {
				if key == "$schema" || key == "definitions" {
					continue
				}
				value, err := walk(v.Get(key), depth+1)
				if err != nil {
					return nil, err
				}
				out.Set(key, value)
			}
			return out, nil
		}
		return node, nil
	}
	return walk(schema, 0)
}

const confirmationNote = " In this app the user confirms this call before it runs; if they decline or do not answer, nothing changes."

// toolDefinitions are chatToolDefinitions of the listed tools: the definitions
// of the Messages API, in a fixed order so the prompt cache stays warm. They
// are shared and must not be changed.
var toolDefinitions = sync.OnceValue(func() []any {
	tools := slices.DeleteFunc(mcp.ListTools(), func(tool mcp.ToolInfo) bool {
		policy := actions.ToolPolicy(tool.Name)
		return policy == nil || policy.Kind == actions.Excluded
	})
	slices.SortStableFunc(tools, func(a, b mcp.ToolInfo) int { return js.Compare(a.Name, b.Name) })
	out := make([]any, len(tools))
	for i, tool := range tools {
		description := tool.Description
		if actions.ToolPolicy(tool.Name).Kind == actions.Confirm {
			description += confirmationNote
		}
		schema, err := normalizeSchema(tool.InputSchema)
		if err != nil {
			panic(err)
		}
		out[i] = js.NewObject("name", tool.Name, "description", description, "input_schema", schema)
	}
	return out
})

// truncate cuts at max UTF-16 units, never between the halves of a surrogate
// pair.
func truncate(text string, max int) string {
	units := js.Units(text)
	if len(units) <= max {
		return text
	}
	end := max
	if last := units[max-1]; last >= 0xD800 && last <= 0xDBFF {
		end = max - 1
	}
	return js.FromUnits(units[:end]) + "\n[truncated: " + strconv.Itoa(len(units)-end) +
		" more characters. Ask for less, e.g. a narrower date range or a smaller limit.]"
}

type toolOutput struct {
	text    string
	isError bool
	// structured is nil without structured content.
	structured *js.Object
}

// formatToolResult is compact JSON for the model (MCP pretty-prints),
// truncated; images in results are dropped.
func formatToolResult(ctx context.Context, result *js.Object) toolOutput {
	var texts []string
	for _, raw := range list(result.Get("content")) {
		if part := object(raw); part != nil && part.Get("type") == "text" {
			if text, ok := part.Get("text").(string); ok {
				texts = append(texts, text)
			}
		}
	}
	structured := object(result.Get("structuredContent"))
	if structured == nil && len(texts) == 1 && strings.HasPrefix(strings.TrimLeftFunc(texts[0], js.IsSpace), "{") {
		parsed, err := js.Parse([]byte(texts[0]))
		if err != nil {
			report.Breadcrumb(ctx, "chat", "MCP tool returned text that is not JSON", false, map[string]any{"error": err.Error()})
		} else {
			structured = object(parsed)
		}
	}
	var text string
	if structured != nil {
		text = string(js.Stringify(structured))
	} else {
		text = strings.Join(texts, "\n")
	}
	if text == "" {
		text = "{}"
	}
	_, failed := structured.Get("error").(string)
	return toolOutput{
		text:    truncate(text, config.ToolResultMaxChars),
		isError: result.Get("isError") == true || failed, structured: structured,
	}
}

// errorSummary is errorSummary; nil for a result without an error.
func errorSummary(result toolOutput) *string {
	if !result.isError {
		return nil
	}
	message, ok := result.structured.Get("error").(string)
	if !ok {
		message = result.text
	}
	if js.Len(message) > 200 {
		message = js.Slice(message, 0, 199) + "…"
	}
	return &message
}

// callTool runs a tool over the in-memory connection and reads its result as
// the client would.
func callTool(ctx context.Context, userID, name string, args any) (*js.Object, error) {
	result, err := mcp.CallTool(ctx, userID, name, args)
	if err != nil {
		return nil, err
	}
	parsed, err := js.Parse(js.Stringify(result))
	if err != nil {
		return nil, err
	}
	return object(parsed), nil
}
