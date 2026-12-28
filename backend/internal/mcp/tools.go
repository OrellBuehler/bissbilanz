package mcp

import (
	"context"
	"errors"
	"fmt"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/widgets"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// Call is the handler of a tool. args is the parsed input of the tool; a
// resource calls it with the few arguments it has, unchecked. What it returns
// is answered as safe() does: a payload as JSON text, or a *Result as it is.
type Call func(ctx context.Context, userID string, args any) (any, error)

type Tool struct {
	Name string
	Call Call
}

var handlers = map[string]Call{}

// Register adds the handlers of tools; it is meant for package initialisation.
func Register(tools ...Tool) {
	for _, tool := range tools {
		if listed("tools", tool.Name) == nil {
			panic("mcp: unknown tool " + tool.Name)
		}
		handlers[tool.Name] = tool.Call
	}
}

// Missing are the listed tools nobody registered a handler for.
func Missing() []string {
	var names []string
	for _, name := range Names() {
		if handlers[name] == nil {
			names = append(names, name)
		}
	}
	return names
}

// UserError is McpUserError: a message written for the caller.
type UserError struct {
	Message string
	// Cause is reported, never shown.
	Cause error
}

func (e *UserError) Error() string { return e.Message }
func (e *UserError) Unwrap() error { return e.Cause }

// Fail is new McpUserError(message).
func Fail(message string) error { return &UserError{Message: message} }

// Content is a block of a tool result: text, or an image with its data.
type Content struct{ Type, Text, Data, MimeType string }

func Text(text string) Content { return Content{Type: "text", Text: text} }

// Result is McpResult.
type Result struct {
	Content    []Content
	Structured *js.Object
	IsError    bool
}

func (r *Result) object() *js.Object {
	content := make([]any, len(r.Content))
	for i, c := range r.Content {
		if c.Type == "image" {
			content[i] = js.NewObject("type", c.Type, "data", c.Data, "mimeType", c.MimeType)
		} else {
			content[i] = js.NewObject("type", c.Type, "text", c.Text)
		}
	}
	o := js.NewObject("content", content)
	if r.Structured != nil {
		o.Set("structuredContent", r.Structured)
	}
	if r.IsError {
		o.Set("isError", true)
	}
	return o
}

// plain is JSON.parse(JSON.stringify(v)).
func plain(v any) any {
	out, err := js.Parse(js.Stringify(v))
	if err != nil {
		panic(fmt.Errorf("mcp: %w", err))
	}
	return out
}

// AsText is asText.
func AsText(payload any) *Result {
	value := plain(payload)
	result := &Result{Content: []Content{Text(string(js.Indent(value)))}}
	if o, ok := value.(*js.Object); ok {
		result.Structured = o
		_, result.IsError = o.Get("error").(string)
	}
	return result
}

func failure(message string) *Result {
	result := AsText(js.NewObject("error", message))
	result.IsError = true
	return result
}

const internalError = "Internal error. The request could not be completed."

var errNotPorted = errors.New("mcp: no handler for this tool")

// run calls a handler; a panic of it is an error like any other.
func run(ctx context.Context, userID, name string, args any) (out any, err error) {
	call := handlers[name]
	if call == nil {
		return nil, errNotPorted
	}
	defer func() {
		if v := recover(); v != nil {
			err = fmt.Errorf("panic: %v", v)
		}
	}()
	return call(ctx, userID, args)
}

// safe is safe(): the result of a tool, whatever its handler did.
func safe(ctx context.Context, payload any, err error) *Result {
	if err == nil {
		if result, ok := payload.(*Result); ok {
			return result
		}
		return AsText(payload)
	}
	// Before the validation errors: the cause of a written message may be one.
	var user *UserError
	if errors.As(err, &user) {
		if user.Cause != nil {
			report.Error(ctx, user.Cause, report.Tag("source", "mcp"))
		}
		return failure(user.Message)
	}
	var invalid *zod.Error
	if errors.As(err, &invalid) {
		list := make([]any, len(invalid.Issues))
		for i, issue := range invalid.Issues {
			list[i] = js.NewObject("path", joinPath(issue), "message", issue.Get("message"))
		}
		result := AsText(js.NewObject("error", "validation_failed", "issues", list))
		result.IsError = true
		return result
	}
	var refused *api.Error
	if errors.As(err, &refused) && refused.Status < 500 {
		return failure(refused.Message)
	}
	report.Error(ctx, err, report.Tag("source", "mcp"))
	return failure(internalError)
}

// joinPath is issue.path.join('.').
func joinPath(issue *js.Object) string {
	path, _ := issue.Get("path").([]any)
	out := ""
	for i, segment := range path {
		if i > 0 {
			out += "."
		}
		switch x := segment.(type) {
		case string:
			out += x
		case float64:
			out += js.NumberString(x)
		}
	}
	return out
}

// NotifyWidgets is notifyWidgetChange, for the writes of tools.
var NotifyWidgets = func(userID string) { widgets.Notify(userID, "") }

// widgetTools is WIDGET_TOOLS, the writes that change what the widgets draw.
var widgetTools = map[string]bool{
	"log_food": true, "update_entry": true, "delete_entry": true, "copy_entries": true,
	"update_goals": true, "update_preferences": true, "set_day_properties": true,
	"delete_day_properties": true, "log_weight": true, "update_weight": true, "delete_weight": true,
	"update_food": true, "delete_food": true, "merge_foods": true, "update_recipe": true,
	"delete_recipe": true, "log_supplement": true, "unlog_supplement": true,
	"update_meal_type": true, "delete_meal_type": true,
}

// changesWidgets is WIDGET_TOOL_CONDITIONS.
func changesWidgets(name string, args any) bool {
	if name != "update_preferences" {
		return true
	}
	o, _ := args.(*js.Object)
	return !js.IsUndefined(o.Get("activityGoalAdjustment")) || !js.IsUndefined(o.Get("activityCreditPercent"))
}

// toolError is McpServer.createToolError.
func toolError(message string) *js.Object {
	return (&Result{Content: []Content{Text(message)}, IsError: true}).object()
}

// prepareCall is the SDK's tools/call: what it can tell without the handler,
// or the call itself.
func prepareCall(ctx context.Context, userID, name string, raw any) (*js.Object, int, func() *js.Object) {
	if listed("tools", name) == nil {
		if isInherited(name) {
			return toolError(mcpError(invalidParams, "Tool "+name+" disabled")), 2, nil
		}
		return toolError(mcpError(invalidParams, "Tool "+name+" not found")), 2, nil
	}
	if js.IsUndefined(raw) {
		raw = js.NewObject()
	}
	args, invalid := zod.Parse("mcp:"+name, raw)
	if invalid != nil {
		return toolError(mcpError(invalidParams, "Input validation error: Invalid arguments for tool "+name+": "+invalid.MCPMessage())), 5, nil
	}
	return nil, 0, func() *js.Object {
		payload, err := run(ctx, userID, name, args)
		var result *Result
		// get_ai_task is registered without safe() and reports its own errors.
		if err != nil && name == "get_ai_task" && !errors.Is(err, errNotPorted) {
			result = failure(db.ClientText(err))
		} else {
			result = safe(ctx, payload, err)
		}
		if widgetTools[name] && !result.IsError && changesWidgets(name, args) {
			NotifyWidgets(userID)
		}
		if schema := "mcp-output:" + name; zod.Has(schema) && !result.IsError {
			if result.Structured == nil {
				return toolError(mcpError(invalidParams, "Output validation error: Tool "+name+" has an output schema but no structured content was provided"))
			}
			if _, invalid := zod.Parse(schema, result.Structured); invalid != nil {
				return toolError(mcpError(invalidParams, "Output validation error: Invalid structured content for tool "+name+": "+invalid.MCPMessage()))
			}
		}
		return result.object()
	}
}
